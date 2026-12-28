import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { userScope } from '@/shared/lib/contentCache';
import { readThroughCollection } from '@/shared/lib/contentCacheIO';
import {
  emptyQuestionBankFacets,
  fetchQuestionBankFacets,
} from '../services/questionBankLevelService';
import type {
  QuestionBankFacets,
  QuestionBankFilterState,
} from '../types/questionBank';

/**
 * Facet counts for the filter sheet, kept in the on-device content cache.
 *
 * Facets are the slowest read of the bank (one scan over the readable
 * questions), and the answer is the same for the same filter set until content
 * changes. Each filter set is stored under its own key in the signed-in user's
 * scope — the counts depend on what that student may see (premium, bookmarks,
 * mistakes), so they are never shared between accounts — and is re-read only
 * when the `hub` content version moves.
 *
 * The query key is unchanged (`['question-bank', 'facets', filters]`), so the
 * screens and their invalidations keep working as before.
 */

/** Everything the facet read depends on; `sortBy` does not change the counts. */
export const facetCacheSignature = (filters: QuestionBankFilterState): string =>
  [
    filters.level,
    filters.track ?? '',
    String(filters.allTracks ?? false),
    filters.subjectId ?? '',
    filters.chapterId ?? '',
    filters.topicId ?? '',
    filters.universityId ?? '',
    filters.admissionUnitId ?? '',
    filters.year ?? '',
    filters.search ?? '',
    String(filters.bookmarkedOnly ?? false),
    String(filters.mistakesOnly ?? false),
    String(filters.premiumOnly ?? false),
  ].join('|');

export function useQuestionBankFacets(
  filters: QuestionBankFilterState,
  options: { enabled?: boolean; keepPrevious?: boolean } = {}
) {
  const { user } = useAuth();
  const scopeKey = user?.id ? userScope(user.id) : null;

  return useQuery({
    queryKey: ['question-bank', 'facets', filters],
    queryFn: async (): Promise<QuestionBankFacets> => {
      // Without a signed-in user the facet function refuses the call anyway;
      // there is nothing to scope a cache entry to.
      if (!scopeKey) return fetchQuestionBankFacets(filters);

      const { items } = await readThroughCollection<{ facets: QuestionBankFacets }>({
        cacheKey: `question-bank:facets:${scopeKey}:${facetCacheSignature(filters)}`,
        scope: scopeKey,
        entity: 'hub',
        idOf: () => 'facets',
        fetcher: async () => [{ facets: await fetchQuestionBankFacets(filters) }],
      });

      return items[0]?.facets ?? emptyQuestionBankFacets();
    },
    enabled: options.enabled ?? true,
    staleTime: 1000 * 60 * 2,
    ...(options.keepPrevious ? { placeholderData: keepPreviousData } : {}),
  });
}
