import { getContentCache } from './contentCache';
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
 */
export async function readThroughCollection<T>(
  options: ReadThroughOptions<T>
): Promise<{ items: T[]; fromCache: boolean }> {
  const cache = getContentCache();
  let version: string | null = null;
  try {
    version = await fetchContentVersion(options.entity);
    const existing = await cache.getCollection<T>(options.cacheKey);
    if (existing && version && existing.meta.version === version) {
      return { items: existing.items, fromCache: true };
    }
  } catch {
    // Cache/version unreadable → fall through to network.
  }

  const items = await options.fetcher();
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
  return { items, fromCache: false };
}
