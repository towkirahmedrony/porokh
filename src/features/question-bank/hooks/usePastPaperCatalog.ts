import { useQuery } from '@tanstack/react-query';
import { fetchPastPaperCatalog } from '../services/questionBankPastPaperService';
import type { PastPaperInstitution } from '../types/pastPaper';

/**
 * The past-paper catalog, cached for every screen of the drill-down.
 *
 * Home, institution, unit and paper all read this one key, so a count on a tile,
 * the unit list behind it and the paper's own question count come from the same
 * response. Moving between levels reuses the cache instead of re-counting the
 * same rows with a slightly different rule — which is how the two numbers used
 * to disagree.
 */
export function usePastPaperCatalog() {
  const query = useQuery({
    queryKey: ['question-bank', 'past-papers'],
    queryFn: fetchPastPaperCatalog,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 30,
    retry: 1,
  });

  return {
    catalog: (query.data ?? []) as PastPaperInstitution[],
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
