import { useCachedCollection } from '@/shared/lib/useCachedCollection';
import { globalScope } from '@/shared/lib/contentCache';
import { fetchQuestionBankHub } from '../services/questionBankHubService';
import {
  EMPTY_QUESTION_BANK_HUB,
  type QuestionBankHubMode,
  type QuestionBankHubPayload,
} from '../types/questionBankHub';

/**
 * The hub read, cached per mode in IndexedDB (version-checked).
 *
 * Stale-while-revalidate on purpose: returning from the list must not flash a
 * skeleton over content the student saw a moment ago, while a tab that has been
 * open for a while still refreshes in the background.
 *
 * No request is made until the server's stage has decided a mode. The hub never
 * guesses which bank the student gets.
 */
export function useQuestionBankHub(mode: QuestionBankHubMode | null) {
  const query = useCachedCollection<{ payload: QuestionBankHubPayload }>({
    cacheKey: `global:hub:${mode ?? 'default'}`,
    scope: globalScope,
    entity: 'hub',
    enabled: mode !== null,
    idOf: () => 'hub',
    fetcher: async () => [{ payload: await fetchQuestionBankHub(mode) }],
    staleTime: 1000 * 60 * 5,
  });

  const payload = query.data[0]?.payload ?? EMPTY_QUESTION_BANK_HUB;

  return {
    payload,
    /** True only while there is nothing to show for this mode yet. */
    isPending: mode !== null && query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
