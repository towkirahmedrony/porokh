import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useStage } from '@/features/stage/hooks/useStage';
import { resolveBankMode } from '@/features/question-bank/utils/bankMode';
import { fetchPastPaperCatalog } from '@/features/question-bank/services/questionBankPastPaperService';
import { fetchQuestionBankHub } from '@/features/question-bank/services/questionBankHubService';
import { fetchAdmissionHubCatalog } from '@/features/admission/services/admissionHubService';
import { fetchSubjectList, SUBJECTS_QUERY_KEY } from '@/features/exam/hooks/useSubjects';
import { modelPaperService } from '@/features/exam/services/modelPaperService';
import { isModelTrack } from '@/features/exam/constants/modelTracks';
import { readThroughCollection } from '@/shared/lib/contentCacheIO';
import { globalScope } from '@/shared/lib/contentCache';
import { schedulePrefetch, type PrefetchTask } from '@/shared/lib/prefetch';
import type { PastPaperInstitution } from '@/features/question-bank/types/pastPaper';
import type { QuestionBankHubPayload } from '@/features/question-bank/types/questionBankHub';

/**
 * Warm the screens a student is most likely to open next, once Home has
 * painted.
 *
 * Order is the one in docs/DATA_PREFETCH_PLAN.md: the two catalogs the question
 * bank reads, the admission hub catalog, the subject list, then the model paper
 * list. Each task writes into the cache its screen already reads — the
 * IndexedDB collections for the catalogs, the React Query cache for the
 * rest — so nothing here introduces a second store, and a screen opened later
 * finds its data already in place.
 *
 * The scheduler (shared/lib/prefetch.ts) decides when any of this may run: on
 * idle, two at a time, never on data saver or 2G.
 */
export const useHomePrefetch = (): void => {
  const { user } = useAuth();
  const { stage, goal, status } = useStage();
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;

  const bankMode = resolveBankMode({ stage, goal, status });
  const mode = bankMode.mode === 'neutral' ? null : bankMode.mode;
  const modelTrack = isModelTrack(goal) ? goal : null;

  useEffect(() => {
    if (!userId) return;

    const tasks: PrefetchTask[] = [
      {
        key: 'prefetch:papers',
        priority: 1,
        run: () =>
          readThroughCollection<PastPaperInstitution>({
            cacheKey: 'global:papers',
            scope: globalScope,
            entity: 'papers',
            idOf: (item) => item.id,
            fetcher: fetchPastPaperCatalog,
          }),
      },
    ];

    if (mode) {
      tasks.push({
        key: `prefetch:hub:${mode}`,
        priority: 1,
        run: () =>
          readThroughCollection<{ payload: QuestionBankHubPayload }>({
            cacheKey: `global:hub:${mode}`,
            scope: globalScope,
            entity: 'hub',
            idOf: () => 'hub',
            fetcher: async () => [{ payload: await fetchQuestionBankHub(mode) }],
          }),
      });
    }

    tasks.push(
      {
        key: 'prefetch:admission-hub',
        priority: 2,
        run: () =>
          queryClient.prefetchQuery({
            queryKey: ['admission-hub', 'catalog'],
            queryFn: fetchAdmissionHubCatalog,
            staleTime: 5 * 60 * 1000,
          }),
      },
      {
        key: 'prefetch:subjects',
        priority: 2,
        run: () =>
          queryClient.prefetchQuery({
            queryKey: SUBJECTS_QUERY_KEY,
            queryFn: fetchSubjectList,
            staleTime: 30 * 60 * 1000,
          }),
      }
    );

    if (modelTrack) {
      tasks.push({
        key: `prefetch:model-papers:${modelTrack}`,
        priority: 3,
        run: () =>
          queryClient.prefetchQuery({
            queryKey: ['model-papers', modelTrack, 'full', 'all'],
            queryFn: () =>
              modelPaperService.getPapers({
                track: modelTrack,
                scope: 'full',
                subjectId: null,
              }),
            staleTime: 2 * 60 * 1000,
          }),
      });
    }

    schedulePrefetch(tasks, { userId });
  }, [userId, mode, modelTrack, queryClient]);
};
