import { useCallback, useMemo } from 'react';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  fetchQuestionAnswers,
  fetchQuestionPage,
  toggleBookmark as toggleBookmarkRequest,
} from '../services/questionBankService';
import { dedupeQuestions } from '../services/questionBankMapper';
import {
  DEFAULT_QUESTION_BANK_FILTERS,
  type QuestionBankFilterState,
  type QuestionBankLevel,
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

/**
 * The question list behind a read screen.
 *
 * It reuses the bank's own paged read, answer-key read and bookmark write, so a
 * question shown here is fetched, revealed and saved exactly as on the full
 * list. Paging is kept: a paper holds 60–80 questions and mounting them all at
 * once is what the read screen must avoid.
 */
export function useBankReader(scope: BankReadScope, enabled = true) {
  const queryClient = useQueryClient();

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

  const questionsQuery = useInfiniteQuery({
    queryKey: ['question-bank', 'read', filters],
    queryFn: ({ pageParam }) => fetchQuestionPage(filters, pageParam),
    initialPageParam: 0,
    getNextPageParam: (lastPage) => lastPage.nextOffset,
    placeholderData: keepPreviousData,
    staleTime: 1000 * 60 * 2,
    enabled,
  });

  const questions = useMemo(
    () => dedupeQuestions((questionsQuery.data?.pages ?? []).flatMap((page) => page.questions)),
    [questionsQuery.data]
  );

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
    if (!questionsQuery.hasNextPage || questionsQuery.isFetchingNextPage) return;
    void questionsQuery.fetchNextPage();
  }, [questionsQuery]);

  const toggleBookmark = async (
    questionId: string,
    isBookmarked: boolean
  ): Promise<void> => {
    await bookmarkMutation.mutateAsync({ questionId, isBookmarked });
  };

  return {
    questions,
    total: questionsQuery.data?.pages[0]?.total ?? 0,
    isLoading: questionsQuery.isPending,
    isError: questionsQuery.isError,
    isFetchingNextPage: questionsQuery.isFetchingNextPage,
    hasMore: Boolean(questionsQuery.hasNextPage),
    loadMore,
    refetch: questionsQuery.refetch,
    answerKeys,
    isAnswersLoading: answersQuery.isLoading,
    toggleBookmark,
    bookmarkUpdatingId: bookmarkMutation.isPending
      ? bookmarkMutation.variables?.questionId ?? null
      : null,
    isBookmarkUpdating: bookmarkMutation.isPending,
  };
}
