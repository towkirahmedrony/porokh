import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getOfflineContentStore } from './store';
import type { OfflinePaperRecord } from './types';
import {
  mapAnswerKey,
  mapQuestion,
} from '@/features/question-bank/services/questionBankMapper';
import type {
  QuestionBankQuestion,
  QuestionBankRpcRow,
} from '@/features/question-bank/types/questionBank';

/**
 * A downloaded paper, read the way the online reader reads one.
 *
 * The file the Worker publishes is the same row shape the question-bank RPC
 * returns, so the reader's own mapper turns it into the very questions the
 * online screen renders — the same card, the same sections, the same answer
 * reveal. No request is made here: the paper is on the device.
 */

const NO_IDS: Set<string> = new Set();

/** The paper as stored, or null when it was never downloaded. */
export const loadDownloadedPaper = async (
  paperId: string
): Promise<OfflinePaperRecord | null> => {
  if (!paperId) return null;
  const store = await getOfflineContentStore();
  return store.getPaper(paperId);
};

/**
 * The downloaded copy of one paper. A store read, not a request: the query has
 * no network path, so `record === null` means "not downloaded", never "failed".
 *
 * `networkMode: 'always'` is required so React Query does not pause this local
 * SQLite/IndexedDB read when the device is offline.
 */
export const useDownloadedPaper = (paperId: string | undefined) => {
  const query = useQuery({
    queryKey: ['offline-content', 'paper', paperId],
    queryFn: () => loadDownloadedPaper(paperId ?? ''),
    enabled: Boolean(paperId),
    networkMode: 'always',
    staleTime: 30 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  return {
    record: query.data ?? null,
    isLoading: query.isPending,
    /** The store itself failed to answer — shown, not swallowed. */
    error: (query.error as unknown) ?? null,
    refetch: query.refetch,
  };
};

/** The stored questions in the shape the reader renders. */
export const toReaderQuestions = (record: OfflinePaperRecord): QuestionBankQuestion[] =>
  (record.payload.questions ?? []).map((row) =>
    mapQuestion(row as unknown as QuestionBankRpcRow, {
      bookmarkedIds: NO_IDS,
      wrongIds: NO_IDS,
    })
  );

/** The paper's printed order, which the payload carries per question. */
export const toReaderSequence = (record: OfflinePaperRecord): Map<string, number> => {
  const sequence = new Map<string, number>();
  for (const row of record.payload.questions ?? []) {
    const questionId = String((row as { id?: unknown })?.id ?? '');
    const order = Number((row as { sequence?: unknown })?.sequence);
    if (questionId && Number.isFinite(order)) sequence.set(questionId, order);
  }
  return sequence;
};

/** The answer key, from the payload's separate `answers` array. */
export const toReaderAnswerKeys = (
  record: OfflinePaperRecord
): Map<string, string[]> => {
  const keys = new Map<string, string[]>();
  for (const row of record.payload.answers ?? []) {
    const key = mapAnswerKey(row);
    if (key) keys.set(key.questionId, key.correctOptionIds);
  }
  return keys;
};

/**
 * The reader's interface, answered from the device.
 *
 * Same members as `useBankReader` so the page does not branch on where the
 * paper came from. Bookmarking is a server write and does nothing offline.
 */
export const useDownloadedPaperReader = (
  record: OfflinePaperRecord | null,
  isLoading = false
) => {
  const questions = useMemo(
    () => (record ? toReaderQuestions(record) : []),
    [record]
  );
  const paperSequence = useMemo(
    () => (record ? toReaderSequence(record) : new Map<string, number>()),
    [record]
  );
  const answerKeys = useMemo(
    () => (record ? toReaderAnswerKeys(record) : new Map<string, string[]>()),
    [record]
  );

  return {
    questions,
    total: questions.length,
    isLoading,
    isError: false,
    isFetchingNextPage: false,
    hasMore: false,
    loadMore: (): void => undefined,
    refetch: async (): Promise<void> => undefined,
    paperSequence,
    answerKeys,
    isAnswersLoading: false,
    isAnswersError: false,
    toggleBookmark: async (
      _questionId: string,
      _isBookmarked: boolean
    ): Promise<void> => undefined,
    bookmarkUpdatingId: null as string | null,
    isBookmarkUpdating: false,
  };
};
