import { useQuery } from '@tanstack/react-query';
import { getQuestionBankFilters } from '../services/questionBankService';

/**
 * Subject → chapter → topic names and order.
 *
 * The bank's existing filter read already returns the active taxonomy the
 * mapper uses for question labels; the subject flow only needs the names, so it
 * shares that query key instead of adding another read.
 */
export function useBankTaxonomy(enabled = true) {
  const query = useQuery({
    queryKey: ['question-bank', 'filters'],
    queryFn: getQuestionBankFilters,
    staleTime: 1000 * 60 * 10,
    // A downloaded paper is read from the device: nothing is requested for it.
    enabled,
  });

  return {
    subjects: query.data?.subjects ?? [],
    chapters: query.data?.chapters ?? [],
    topics: query.data?.topics ?? [],
    institutions: query.data?.institutions ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
