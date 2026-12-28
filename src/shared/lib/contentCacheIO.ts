import { getContentCache, scopeClearGeneration } from './contentCache';
import { fetchContentVersion, type ContentEntity } from './contentVersion';

export interface ReadThroughOptions<T> {
  cacheKey: string;
  scope: string;
  entity: ContentEntity;
  fetcher: () => Promise<T[]>;
  idOf?: (item: T, index: number) => string;
}

/**
 * Version-checked read-through over the IndexedDB content cache.
 *
 * For service functions that are not React hooks: returns cached data when the
 * content version is unchanged (skipping the download), otherwise fetches,
 * stores and enforces the size limit. Failures to read/write the cache never
 * break the fetch path.
 *
 * With nothing cached there is no version to compare, so the version is read
 * beside the download instead of before it: the first read waits for one round
 * trip, not two.
 *
 * Two callers asking for the same collection at the same time (a screen and its
 * background prefetch, for example) share one read instead of downloading the
 * same rows twice.
 */
const inFlightReads = new Map<
  string,
  Promise<{ items: unknown[]; fromCache: boolean }>
>();

export function readThroughCollection<T>(
  options: ReadThroughOptions<T>
): Promise<{ items: T[]; fromCache: boolean }> {
  const pending = inFlightReads.get(options.cacheKey);
  if (pending) return pending as Promise<{ items: T[]; fromCache: boolean }>;

  const run = runReadThrough(options).finally(() => {
    inFlightReads.delete(options.cacheKey);
  });
  inFlightReads.set(
    options.cacheKey,
    run as Promise<{ items: unknown[]; fromCache: boolean }>
  );
  return run;
}

async function runReadThrough<T>(
  options: ReadThroughOptions<T>
): Promise<{ items: T[]; fromCache: boolean }> {
  const cache = getContentCache();
  // If this scope is wiped while the read is in flight (sign-out, account
  // switch), the rows belong to the account that just left: do not write them
  // back into the cache the next account will read.
  const generationAtStart = scopeClearGeneration(options.scope);

  const store = async (items: T[], version: string | null): Promise<void> => {
    if (scopeClearGeneration(options.scope) !== generationAtStart) return;
    try {
      await cache.putCollection({
        key: options.cacheKey,
        scope: options.scope,
        entity: options.entity,
        items,
        version,
        idOf: options.idOf,
      });
      await cache.enforceLimit();
    } catch {
      // Cache write failure must not break the fetch.
    }
  };

  let existing = null;
  try {
    existing = await cache.getCollection<T>(options.cacheKey);
  } catch {
    // Cache unreadable → treat as a cold read.
  }

  if (existing) {
    let version: string | null = null;
    try {
      version = await fetchContentVersion(options.entity);
    } catch {
      // Version unknown → revalidate.
    }
    if (version && existing.meta.version === version) {
      return { items: existing.items, fromCache: true };
    }

    try {
      const items = await options.fetcher();
      await store(items, version);
      return { items, fromCache: false };
    } catch (error) {
      // Offline (or the refresh failed): the cached copy is still the best
      // answer the device has, so keep serving it instead of failing the read.
      console.warn('[contentCache] refresh failed, serving cached copy:', options.cacheKey, error);
      return { items: existing.items, fromCache: true };
    }
  }

  const [items, version] = await Promise.all([
    options.fetcher(),
    fetchContentVersion(options.entity).catch(() => null),
  ]);
  await store(items, version);
  return { items, fromCache: false };
}
