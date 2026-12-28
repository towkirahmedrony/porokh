/**
 * Persistent content cache for heavy, rarely-changing data
 * (subjects, topics, papers, question-bank questions).
 *
 * Stored in IndexedDB, not localStorage: the persisted react-query snapshot in
 * localStorage is synchronous and tiny, while a question bank can be megabytes.
 *
 * Data model (deliberately reusable by the future offline unit download):
 *
 *   collections  { key, scope, entity, version, updatedAt, savedAt, itemCount }
 *   items        { key, collectionKey, scope, entity, itemId, data, savedAt }
 *
 * A collection is one coherent read (e.g. `global:subjects`,
 * `global:paper:<paperId>`, `user:<id>:bookmarks`). Its `items` are the rows.
 * The offline unit download can reuse the exact same shape with a collection
 * key like `global:unit:<unitId>` and its questions as items — no new store.
 *
 * `scope` separates global content from per-user data (`user:<id>`); signing out
 * clears the user scope. The store enforces a size limit with LRU eviction.
 */

const DB_NAME = 'porokh-content-cache';
// v2: recreate stores if an older/empty database exists without them.
const DB_VERSION = 2;
const STORE_COLLECTIONS = 'collections';
const STORE_ITEMS = 'items';

export interface CachedCollectionMeta {
  key: string;
  scope: string;
  entity: string;
  version: string | null;
  updatedAt: string | null;
  savedAt: number;
  itemCount: number;
}

export interface CachedCollection<T> {
  meta: CachedCollectionMeta;
  items: T[];
}

const requestResult = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB request failed'));
  });

const txDone = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction failed'));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
  });

const openDb = (): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_COLLECTIONS)) {
        const collections = db.createObjectStore(STORE_COLLECTIONS, {
          keyPath: 'key',
        });
        collections.createIndex('scope', 'scope', { unique: false });
        collections.createIndex('savedAt', 'savedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        const items = db.createObjectStore(STORE_ITEMS, { keyPath: 'key' });
        items.createIndex('collectionKey', 'collectionKey', { unique: false });
        items.createIndex('scope', 'scope', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });

/** Default cache ceiling: 40 MB across all collections. */
export const CONTENT_CACHE_MAX_BYTES = 40 * 1024 * 1024;

const approxBytes = (value: unknown): number => {
  try {
    return JSON.stringify(value).length * 2;
  } catch {
    return 0;
  }
};

const itemKey = (collectionKey: string, id: string | number): string =>
  `${collectionKey}\u0000${id}`;

const itemIdOf = (item: unknown, index: number): string => {
  if (item && typeof item === 'object') {
    const record = item as Record<string, unknown>;
    if (typeof record.id === 'string' && record.id) return record.id;
    if (typeof record.id === 'number') return String(record.id);
  }
  return `#${index}`;
};

export interface PutCollectionOptions<T> {
  key: string;
  scope: string;
  entity: string;
  items: T[];
  version: string | null;
  updatedAt?: string | null;
  /** Override the item id extraction (default: `item.id`). */
  idOf?: (item: T, index: number) => string;
}

export interface ContentCache {
  getCollection<T>(key: string): Promise<CachedCollection<T> | null>;
  putCollection<T>(options: PutCollectionOptions<T>): Promise<void>;
  /** Stores a collection only when its version differs from the cached one. */
  hasVersion(key: string, version: string | null): Promise<boolean>;
  deleteCollection(key: string): Promise<void>;
  deleteScope(scope: string): Promise<void>;
  clearAll(): Promise<void>;
  totalBytes(): Promise<number>;
  enforceLimit(maxBytes?: number): Promise<void>;
}

const createIndexedDbCache = (): ContentCache => {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const db = () => (dbPromise ??= openDb());

  const getCollection = async <T>(key: string): Promise<CachedCollection<T> | null> => {
    const database = await db();
    const readTx = database.transaction(
      [STORE_COLLECTIONS, STORE_ITEMS],
      'readonly'
    );
    const meta = (await requestResult(
      readTx.objectStore(STORE_COLLECTIONS).get(key)
    )) as CachedCollectionMeta | undefined;
    if (!meta) return null;

    const items = (await requestResult(
      readTx.objectStore(STORE_ITEMS).index('collectionKey').getAll(key)
    )) as Array<{ key: string; data: T }>;
    return { meta, items: items.map((row) => row.data) };
  };

  const putCollection = async <T>(options: PutCollectionOptions<T>): Promise<void> => {
    const database = await db();
    const tx = database.transaction(
      [STORE_COLLECTIONS, STORE_ITEMS],
      'readwrite'
    );
    const itemsStore = tx.objectStore(STORE_ITEMS);
    const collectionsStore = tx.objectStore(STORE_COLLECTIONS);

    // Replace the whole collection: old rows that no longer exist are removed.
    await new Promise<void>((resolve, reject) => {
      const cursorRequest = itemsStore.index('collectionKey').openKeyCursor(
        IDBKeyRange.only(options.key)
      );
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor) {
          resolve();
          return;
        }
        itemsStore.delete(cursor.primaryKey);
        cursor.continue();
      };
      cursorRequest.onerror = () =>
        reject(cursorRequest.error ?? new Error('IndexedDB cursor failed'));
    });

    const idOf = options.idOf ?? itemIdOf;
    options.items.forEach((item, index) => {
      itemsStore.put({
        key: itemKey(options.key, idOf(item as T, index)),
        collectionKey: options.key,
        scope: options.scope,
        entity: options.entity,
        data: item,
        savedAt: Date.now(),
      });
    });

    const meta: CachedCollectionMeta = {
      key: options.key,
      scope: options.scope,
      entity: options.entity,
      version: options.version ?? null,
      updatedAt: options.updatedAt ?? null,
      savedAt: Date.now(),
      itemCount: options.items.length,
    };
    collectionsStore.put(meta);
    await txDone(tx);
  };

  const hasVersion = async (key: string, version: string | null): Promise<boolean> => {
    if (!version) return false;
    const database = await db();
    const tx = database.transaction(STORE_COLLECTIONS, 'readonly');
    const meta = (await requestResult(
      tx.objectStore(STORE_COLLECTIONS).get(key)
    )) as CachedCollectionMeta | undefined;
    return Boolean(meta && meta.version === version);
  };

  const deleteCollection = async (key: string): Promise<void> => {
    const database = await db();
    const tx = database.transaction(
      [STORE_COLLECTIONS, STORE_ITEMS],
      'readwrite'
    );
    tx.objectStore(STORE_COLLECTIONS).delete(key);
    await new Promise<void>((resolve, reject) => {
      const request = tx.objectStore(STORE_ITEMS).index('collectionKey').openKeyCursor(
        IDBKeyRange.only(key)
      );
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve();
          return;
        }
        tx.objectStore(STORE_ITEMS).delete(cursor.primaryKey);
        cursor.continue();
      };
      request.onerror = () =>
        reject(request.error ?? new Error('IndexedDB cursor failed'));
    });
    await txDone(tx);
  };

  const deleteByScope = async (scope: string): Promise<void> => {
    const database = await db();
    const tx = database.transaction(
      [STORE_COLLECTIONS, STORE_ITEMS],
      'readwrite'
    );
    const collectionKeys = (await requestResult(
      tx.objectStore(STORE_COLLECTIONS).index('scope').getAllKeys(scope)
    )) as IDBValidKey[];
    const itemKeys = (await requestResult(
      tx.objectStore(STORE_ITEMS).index('scope').getAllKeys(scope)
    )) as IDBValidKey[];

    const collectionsStore = tx.objectStore(STORE_COLLECTIONS);
    const itemsStore = tx.objectStore(STORE_ITEMS);
    collectionKeys.forEach((key) => collectionsStore.delete(key));
    itemKeys.forEach((key) => itemsStore.delete(key));
    await txDone(tx);
  };

  const clearAll = async (): Promise<void> => {
    const database = await db();
    const tx = database.transaction(
      [STORE_COLLECTIONS, STORE_ITEMS],
      'readwrite'
    );
    tx.objectStore(STORE_COLLECTIONS).clear();
    tx.objectStore(STORE_ITEMS).clear();
    await txDone(tx);
  };

  const totalBytes = async (): Promise<number> => {
    const database = await db();
    const tx = database.transaction(
      [STORE_COLLECTIONS, STORE_ITEMS],
      'readonly'
    );
    const metas = (await requestResult(
      tx.objectStore(STORE_COLLECTIONS).getAll()
    )) as CachedCollectionMeta[];
    const items = (await requestResult(
      tx.objectStore(STORE_ITEMS).getAll()
    )) as Array<{ data: unknown }>;
    return (
      items.reduce((total, row) => total + approxBytes(row.data), 0) +
      metas.reduce((total, meta) => total + approxBytes(meta), 0)
    );
  };

  const enforceLimit = async (
    maxBytes: number = CONTENT_CACHE_MAX_BYTES
  ): Promise<void> => {
    let bytes = await totalBytes();
    if (bytes <= maxBytes) return;

    const database = await db();
    const tx = database.transaction(STORE_COLLECTIONS, 'readonly');
    const metas = (await requestResult(
      tx.objectStore(STORE_COLLECTIONS).getAll()
    )) as CachedCollectionMeta[];
    // LRU: evict the least-recently-saved collections first.
    metas.sort((a, b) => a.savedAt - b.savedAt);
    for (const meta of metas) {
      if (bytes <= maxBytes) break;
      await deleteCollection(meta.key);
      bytes = await totalBytes();
    }
  };

  return {
    getCollection,
    putCollection,
    hasVersion,
    deleteCollection,
    deleteScope: deleteByScope,
    clearAll,
    totalBytes,
    enforceLimit,
  };
};

/** In-memory fallback so the cache API works in tests / without IndexedDB. */
const createMemoryCache = (): ContentCache => {
  const collections = new Map<
    string,
    { meta: CachedCollectionMeta; items: Array<{ key: string; data: unknown }> }
  >();

  return {
    async getCollection<T>(key: string) {
      const entry = collections.get(key);
      if (!entry) return null;
      return {
        meta: entry.meta,
        items: entry.items.map((item) => item.data as T),
      };
    },
    async putCollection(options) {
      const idOf = options.idOf ?? itemIdOf;
      collections.set(options.key, {
        meta: {
          key: options.key,
          scope: options.scope,
          entity: options.entity,
          version: options.version ?? null,
          updatedAt: options.updatedAt ?? null,
          savedAt: Date.now(),
          itemCount: options.items.length,
        },
        items: options.items.map((item, index) => ({
          key: itemKey(options.key, idOf(item, index)),
          data: item,
        })),
      });
    },
    async hasVersion(key, version) {
      if (!version) return false;
      return collections.get(key)?.meta.version === version;
    },
    async deleteCollection(key) {
      collections.delete(key);
    },
    async deleteScope(scope) {
      for (const [key, entry] of collections) {
        if (entry.meta.scope === scope) collections.delete(key);
      }
    },
    async clearAll() {
      collections.clear();
    },
    async totalBytes() {
      let total = 0;
      for (const entry of collections.values()) {
        total += approxBytes(entry.meta);
        for (const item of entry.items) total += approxBytes(item.data);
      }
      return total;
    },
    async enforceLimit(maxBytes = CONTENT_CACHE_MAX_BYTES) {
      let bytes = await this.totalBytes();
      if (bytes <= maxBytes) return;
      const sorted = [...collections.entries()].sort(
        (a, b) => a[1].meta.savedAt - b[1].meta.savedAt
      );
      for (const [key] of sorted) {
        if (bytes <= maxBytes) break;
        collections.delete(key);
        bytes = await this.totalBytes();
      }
    },
  };
};

let singleton: ContentCache | null = null;

export const getContentCache = (): ContentCache => {
  if (!singleton) {
    singleton =
      typeof indexedDB !== 'undefined'
        ? createIndexedDbCache()
        : createMemoryCache();
  }
  return singleton;
};

/** Scope helpers: user data is cleared on logout; global content is not. */
export const globalScope = 'global';
export const userScope = (userId: string): string => `user:${userId}`;

/**
 * How many times a scope has been cleared in this session.
 *
 * A read that started before a sign-out must not write its rows back after the
 * scope was wiped — that is how a previous account's collection would reappear
 * on a shared device. Readers snapshot this number before the fetch and skip
 * the write when it moved.
 */
const scopeClears = new Map<string, number>();

export const scopeClearGeneration = (scope: string): number =>
  scopeClears.get(scope) ?? 0;

const noteScopeCleared = (scope: string): void => {
  scopeClears.set(scope, scopeClearGeneration(scope) + 1);
};

/** Full logout wipe for a user's cached content scope. */
export const clearUserContentCache = async (userId: string): Promise<void> => {
  const scope = userScope(userId);
  noteScopeCleared(scope);
  try {
    await getContentCache().deleteScope(scope);
  } catch (error) {
    console.warn('Failed to clear user content cache:', error);
  }
};
