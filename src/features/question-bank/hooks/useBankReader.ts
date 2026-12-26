import { useCallback, useMemo } from 'react';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { readThroughCollection } from '@/shared/lib/contentCacheIO';
import { userScope } from '@/shared/lib/contentCache';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  fetchAllQuestionPages,
  fetchPaperQuestionSequence,
  fetchQuestionAnswers,
  fetchQuestionPage,
  toggleBookmark as toggleBookmarkRequest,
} from '../services/questionBankService';
import { dedupeQuestions } from '../services/questionBankMapper';
import {
  DEFAULT_QUESTION_BANK_FILTERS,
  type QuestionBankFilterState,
  type QuestionBankPage,
  type QuestionBankLevel,
  type QuestionBankQuestion,
  type QuestionBankTrack,
} from '../types/questionBank';

/**
 * One read scope of the bank: the paper being revised, or the subject, chapter
 * or topic being browsed. It is a filter set, nothing else — the server still
 * decides what the student may see at each level.
 */
export interface BankReadScope {
  level: QuestionBankLevel;
  allTracks?: boolean;
  track?: QuestionBankTrack | '';
  examId?: string;
  subjectId?: string;
  chapterId?: string;
  topicId?: string;
  universityId?: string;
  admissionUnitId?: string;
  /** A paper key ("2025-26|shift-1|") from the read filters. */
  year?: string;
}

interface BankReaderOptions {
  /**
   * A paper is a closed set, so its screen fetches every page before rendering
   * and never shows a pager. Subject scopes stay paged and load on demand.
   */
  fetchAll?: boolean;
}

const EMPTY_SEQUENCE = new Map<string, number>();

/** A stable cache key for a filter scope, independent of object key order. */
const filterCacheKey = (scope: BankReadScope, filters: QuestionBankFilterState): string => {
  const parts = [
    scope.level,
    scope.track ?? '',
    scope.examId ?? '',
    scope.subjectId ?? '',
    scope.chapterId ?? '',
    scope.topicId ?? '',
    scope.universityId ?? '',
    scope.admissionUnitId ?? '',
    scope.year ?? '',
    filters.search ?? '',
    filters.sortBy ?? '',
    String(filters.bookmarkedOnly ?? false),
    String(filters.mistakesOnly ?? false),
    String(filters.premiumOnly ?? false),
  ];
  return parts.join('|');
};

/**
 * The question list behind a read screen.
 *
 * It reuses the bank's own read, answer-key read and bookmark write, so a
 * question shown here is fetched, revealed and saved exactly as on the full
 * list. Answer keys are requested once for the whole rendered set, never per
 * question.
 */
export function useBankReader(
  scope: BankReadScope,
  enabled = true,
  options: BankReaderOptions = {}
) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const fetchAll = options.fetchAll ?? false;
  const scopeKey = user?.id ? userScope(user.id) : 'anon';

  const filters = useMemo<QuestionBankFilterState>(
    () => ({
      ...DEFAULT_QUESTION_BANK_FILTERS,
      level: scope.level,
      allTracks: scope.allTracks ?? true,
      track: scope.track ?? '',
      examId: scope.examId ?? '',
      subjectId: scope.subjectId ?? '',
      chapterId: scope.chapterId ?? '',
      topicId: scope.topicId ?? '',
      universityId: scope.universityId ?? '',
      admissionUnitId: scope.admissionUnitId ?? '',
      year: scope.year ?? '',
      sortBy: 'newest',
      listView: true,
    }),
    [
      scope.level,
      scope.allTracks,
      scope.track,
      scope.examId,
      scope.subjectId,
      scope.chapterId,
      scope.topicId,
      scope.universityId,
      scope.admissionUnitId,
      scope.year,
    ]
  );

  const pagesQuery = useInfiniteQuery({
    queryKey: ['question-bank', 'read', filters],
    queryFn: ({ pageParam }) => fetchQuestionPage(filters, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 2,
    enabled: enabled && !fetchAll,
  });

  const wholeQuery = useQuery({
    queryKey: ['question-bank', 'read', 'all', filters],
    queryFn: async () => {
      const { items } = await readThroughCollection<QuestionBankPage>({
        cacheKey: `questions:${scopeKey}:paper:${filterCacheKey(scope, { ...filters, listView: true })}`,
        scope: scopeKey,
        entity: 'questions',
        idOf: () => 'page',
        fetcher: async () => [await fetchAllQuestionPages(filters)],
      });
      return items[0];
    },
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 2,
    enabled: enabled && fetchAll,
  });

  const activeQuery = fetchAll ? wholeQuery : pagesQuery;

  /*
   * A paper is read in its printed order, which the read RPC cannot supply: it
   * sorts by creation time and one paper's questions share a timestamp. The
   * sequence read is small, runs beside the questions, and is part of the
   * screen's loading state so the numbers never appear in one order and then
   * move.
   */
  const examId = scope.examId ?? '';
  const sequenceQuery = useQuery({
    queryKey: ['question-bank', 'paper-sequence', examId],
    queryFn: () => fetchPaperQuestionSequence(examId),
    enabled: enabled && Boolean(examId),
    staleTime: 1000 * 60 * 10,
    retry: 1,
  });

  const questions = useMemo<QuestionBankQuestion[]>(() => {
    if (fetchAll) return wholeQuery.data?.questions ?? [];
    return dedupeQuestions(
      (pagesQuery.data?.pages ?? []).flatMap((page) => page.questions)
    );
  }, [fetchAll, wholeQuery.data, pagesQuery.data]);

  const answerQuestionIds = useMemo(
    () => questions.filter((question) => !question.isLocked).map((question) => question.id),
    [questions]
  );

  const answersQuery = useQuery({
    queryKey: ['question-bank', 'answers', answerQuestionIds],
    queryFn: () => fetchQuestionAnswers(answerQuestionIds),
    enabled: answerQuestionIds.length > 0,
    staleTime: 1000 * 60 * 10,
    placeholderData: keepPreviousData,
  });

  const answerKeys = useMemo(
    () =>
      new Map(
        (answersQuery.data ?? []).map((answer) => [
          answer.questionId,
          answer.correctOptionIds,
        ])
      ),
    [answersQuery.data]
  );

  const bookmarkMutation = useMutation({
    mutationFn: ({
      questionId,
      isBookmarked,
    }: {
      questionId: string;
      isBookmarked: boolean;
    }) => toggleBookmarkRequest(questionId, isBookmarked),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['question-bank', 'read'] }),
        queryClient.invalidateQueries({ queryKey: ['question-bank', 'questions'] }),
        queryClient.invalidateQueries({ queryKey: ['exams', 'bookmarks'] }),
      ]);
    },
  });

  const loadMore = useCallback(() => {
    if (!pagesQuery.hasNextPage || pagesQuery.isFetchingNextPage) return;
    void pagesQuery.fetchNextPage();
  }, [pagesQuery.hasNextPage, pagesQuery.isFetchingNextPage, pagesQuery.fetchNextPage]);

  const toggleBookmark = useCallback(
    async (questionId: string, isBookmarked: boolean): Promise<void> => {
      await bookmarkMutation.mutateAsync({ questionId, isBookmarked });
    },
    [bookmarkMutation.mutateAsync]
  );

  return {
    questions,
    total: fetchAll
      ? wholeQuery.data?.total ?? questions.length
      : pagesQuery.data?.pages[0]?.total ?? 0,
    isLoading:
      activeQuery.isPending || (Boolean(examId) && sequenceQuery.isPending),
    isError: activeQuery.isError,
    isFetchingNextPage: pagesQuery.isFetchingNextPage,
    hasMore: fetchAll ? false : Boolean(pagesQuery.hasNextPage),
    loadMore,
    refetch: async () => {
      await Promise.all([
        activeQuery.refetch(),
        ...(examId ? [sequenceQuery.refetch()] : []),
      ]);
    },
    /** Empty when the paper did not load (a subject view, or a locked paper). */
    paperSequence: sequenceQuery.data ?? EMPTY_SEQUENCE,
    answerKeys,
    // A later page keeps the previous answers as placeholder data, so a
    // fetch in flight must not read as "this question has no answer".
    isAnswersLoading: answersQuery.isFetching && answerQuestionIds.length > 0,
    isAnswersError: answersQuery.isError,
    toggleBookmark,
    bookmarkUpdatingId: bookmarkMutation.isPending
      ? bookmarkMutation.variables?.questionId ?? null
      : null,
    isBookmarkUpdating: bookmarkMutation.isPending,
  };
}
