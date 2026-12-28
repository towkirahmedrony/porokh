import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getContentCache,
  scopeClearGeneration,
  type CachedCollection,
} from './contentCache';
import {
  fetchContentVersion,
  type ContentEntity,
} from './contentVersion';

export interface UseCachedCollectionOptions<T> {
  /** Stable cache key, e.g. `global:papers` or `global:paper:<id>`. */
  cacheKey: string;
  scope: string;
  entity: ContentEntity;
  fetcher: () => Promise<T[]>;
  idOf?: (item: T, index: number) => string;
  enabled?: boolean;
  /** How long the in-memory react-query result stays fresh. */
  staleTime?: number;
}

export interface UseCachedCollectionResult<T> {
  data: T[];
  /** True only while there is nothing to show (no cache and first load). */
  isPending: boolean;
  /** True while a background refresh is running. */
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  /** True when the data shown came from the on-device cache. */
  fromCache: boolean;
  refetch: () => Promise<void>;
}

/**
 * Stale-while-revalidate over the IndexedDB content cache.
 *
 *  - On mount the cached collection is read and shown immediately.
 *  - The network refresh checks the Supabase content version first; if the
 *    version is unchanged the download is skipped entirely.
 *  - With nothing cached there is no version to compare, so the version is
 *    read beside the download rather than before it: a cold start waits for
 *    one round trip, not two.
 *  - When it does fetch, the collection is written back and the cache size
 *    limit is enforced.
 *
 * When the version RPC is not deployed yet, `fetchContentVersion` returns null
 * and the hook simply refreshes unconditionally (never breaks the screen).
 */
export function useCachedCollection<T>(
  options: UseCachedCollectionOptions<T>
): UseCachedCollectionResult<T> {
  const { cacheKey, scope, entity, fetcher, idOf, enabled = true, staleTime } = options;
  const [cached, setCached] = useState<T[] | undefined>(undefined);
  const [cachedLoaded, setCachedLoaded] = useState(false);
  const cacheRef = useRef(getContentCache());

  // Show the on-device copy immediately.
  useEffect(() => {
    let cancelled = false;
    setCachedLoaded(false);
    cacheRef.current
      .getCollection<T>(cacheKey)
      .then((collection: CachedCollection<T> | null) => {
        if (cancelled) return;
        setCached(collection?.items);
        setCachedLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setCachedLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [cacheKey]);

  const query = useQuery({
    queryKey: ['content-cache', cacheKey],
    enabled,
    staleTime: staleTime ?? 1000 * 60 * 5,
    gcTime: 1000 * 60 * 30,
    retry: 1,
    queryFn: async (): Promise<T[]> => {
      const cache = cacheRef.current;
      const existing = await cache.getCollection<T>(cacheKey);
      // A scope wiped while this read was in flight (sign-out, account switch)
      // must not get its rows written back.
      const generationAtStart = scopeClearGeneration(scope);

      const store = async (items: T[], version: string | null): Promise<void> => {
        if (scopeClearGeneration(scope) !== generationAtStart) return;
        try {
          await cache.putCollection({
            key: cacheKey,
            scope,
            entity,
            items,
            version,
            idOf,
          });
          await cache.enforceLimit();
        } catch {
          // A cache write failure must never break the screen.
        }
      };

      if (existing) {
        const version = await fetchContentVersion(entity);
        if (version && existing.meta.version === version) {
          return existing.items;
        }

        const items = await fetcher();
        await store(items, version);
        return items;
      }

      // Cold cache: the version cannot skip a download that has to happen
      // anyway, so it is fetched beside the data and still recorded for the
      // next visit.
      const [items, version] = await Promise.all([
        fetcher(),
        fetchContentVersion(entity),
      ]);
      await store(items, version);
      return items;
    },
  });

  const data = query.data ?? cached ?? [];
  const hasData = query.data !== undefined || cached !== undefined;
  const isPending = enabled && !hasData && !cachedLoaded;

  return {
    data,
    isPending: isPending || (enabled && !hasData && query.isPending && !cachedLoaded),
    isFetching: query.isFetching,
    isError: query.isError && !hasData,
    error: query.error,
    fromCache: query.data === undefined && cached !== undefined,
    refetch: async () => {
      await query.refetch();
    },
  };
}
