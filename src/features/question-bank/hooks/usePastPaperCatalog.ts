import { fetchPastPaperCatalog } from '../services/questionBankPastPaperService';
import { useCachedCollection } from '@/shared/lib/useCachedCollection';
import { globalScope } from '@/shared/lib/contentCache';
import type { PastPaperInstitution } from '../types/pastPaper';

/**
 * The past-paper catalog, cached for every screen of the drill-down and stored
 * in IndexedDB so it shows instantly and survives offline.
 *
 * Home, institution, unit and paper all read this one key, so a count on a tile,
 * the unit list behind it and the paper's own question count come from the same
 * response. Moving between levels reuses the cache instead of re-counting the
 * same rows with a slightly different rule — which is how the two numbers used
 * to disagree.
 */
export function usePastPaperCatalog() {
  const query = useCachedCollection<PastPaperInstitution>({
    cacheKey: 'global:papers',
    scope: globalScope,
    entity: 'papers',
    fetcher: fetchPastPaperCatalog,
    idOf: (item) => item.id,
    staleTime: 1000 * 60 * 5,
  });

  return {
    catalog: query.data,
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
