import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  extractSubmittedResultId,
  type SubmitPayload,
} from '@/features/exam/utils/examSubmission';
import { postExamSubmission } from '@/features/exam/utils/examSubmissionRequest';
import type { Question } from '@/features/exam/types/exam';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useOfflineExam } from '@/features/exam/offline/useOfflineExam';
import { saveOfflineAnswer, submitOfflineAttemptLocally } from '@/features/offline-content/offlineAttempt';
import {
  buildOfflineResult,
  openDownloadedExam,
  toAdmissionAttempt,
} from '@/features/offline-content/offlineExamSource';
import { admissionExamService, mapAttemptQuestion } from '../services/admissionExamService';
import type { AdmissionAttempt } from '../types/admission';

/**
 * Admission exam sessions reuse the backend's authoritative attempt lifecycle.
 * The browser never receives the answer key and never computes a trusted score.
 *
 * Offline is only a different source for the same session: when the attempt
 * cannot be reached, the paper the student downloaded answers instead — the
 * same questions, the same screens, a device-generated attempt id. That id is
 * what the queued submission carries, so the server grades it once and an
 * interrupted retry stays the same attempt. A server answer that is a decision
 * (quota, premium, window, already taken) is never replaced by a download.
 */

type OfflineSessionState = {
  attempt: AdmissionAttempt;
  questions: Question[];
};

const isNetworkError = (error: unknown): boolean => {
  const candidate = error as { response?: { status?: number } };
  return !candidate?.response;
};

/** The server did not answer: no response at all, or a 5xx it could not serve. */
const isUnreachable = (error: unknown): boolean => {
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (typeof status === 'number') return status >= 500;
  return isNetworkError(error);
};

export const useAdmissionExamSession = (examId: string | undefined) => {
  const offline = useOfflineExam();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [offlineSession, setOfflineSession] = useState<OfflineSessionState | null>(null);

  const attemptQuery = useQuery({
    queryKey: ['admission', 'attempt', examId],
    queryFn: () => admissionExamService.startAttempt(examId ?? ''),
    enabled: Boolean(examId),
    retry: 0,
    staleTime: Infinity,
    gcTime: 5 * 60 * 1000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const onlineAttempt = attemptQuery.data ?? null;
  const bundledQuestions = Array.isArray(onlineAttempt?.questions)
    ? onlineAttempt.questions
    : null;

  // The start response already carries the sanitised question set, so the
  // second request is only needed for older responses or a resume whose
  // payload could not include it.
  const questionsQuery = useQuery({
    queryKey: ['admission', 'attempt-questions', onlineAttempt?.id],
    queryFn: () =>
      admissionExamService.getAttemptQuestions(onlineAttempt?.id ?? ''),
    enabled: Boolean(onlineAttempt?.id) && !bundledQuestions?.length,
    retry: 1,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const onlineQuestions = useMemo(
    () =>
      (bundledQuestions?.length ? bundledQuestions : questionsQuery.data?.questions ?? []).map(
        mapAttemptQuestion
      ),
    [bundledQuestions, questionsQuery.data]
  );

  // When the attempt cannot be reached, the downloaded paper answers instead.
  useEffect(() => {
    if (!examId || !userId || !attemptQuery.isError || offlineSession) return;
    if (!isUnreachable(attemptQuery.error)) return;

    let cancelled = false;
    void (async () => {
      try {
        const dataset = await openDownloadedExam(userId, examId);
        if (cancelled || !dataset) return;

        setOfflineSession({
          attempt: toAdmissionAttempt(dataset.attempt, dataset.questions),
          questions: dataset.questions,
        });
      } catch {
        // No downloaded paper: the online error state remains authoritative.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    examId,
    userId,
    attemptQuery.isError,
    attemptQuery.error,
    offlineSession,
  ]);

  const isOfflineMode = Boolean(offlineSession);
  const attempt = isOfflineMode ? offlineSession?.attempt ?? null : onlineAttempt;
  const questions = isOfflineMode ? offlineSession?.questions ?? [] : onlineQuestions;

  const saveDraftMutation = useMutation({
    mutationFn: ({
      answers,
      currentIndex,
    }: {
      answers: Record<string, string>;
      currentIndex: number;
    }) => {
      if (!attempt?.id) return Promise.resolve();
      return admissionExamService.saveDraftAnswers(attempt.id, answers, currentIndex);
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (payload: SubmitPayload) => {
      const response = await postExamSubmission(payload);
      const resultId = extractSubmittedResultId(response.data);
      const result = response.data?.data ?? response.data;
      return { resultId, result };
    },
  });

  // Single submit entry point. Offline the attempt is submitted on the device
  // (the queued submission syncs once, on its own) and graded locally so the
  // review opens now; online it performs the authoritative server submit.
  const submit = (
    payload: SubmitPayload,
    opts?: {
      onSuccess?: (value: { resultId: string; result: unknown }) => void;
      onError?: (error: unknown) => void;
    }
  ): void => {
    if (isOfflineMode) {
      void (async () => {
        try {
          const localId = attempt?.id ?? '';
          if (!localId) throw new Error('NO_ATTEMPT');

          await submitOfflineAttemptLocally(localId);
          opts?.onSuccess?.({ resultId: localId, result: await buildOfflineResult(localId) });
        } catch (error) {
          opts?.onError?.(error);
        }
      })();
      return;
    }

    submitMutation.mutate(payload, opts as Parameters<typeof submitMutation.mutate>[1]);
  };

  // An answer is kept the moment it is tapped: in the downloaded attempt while
  // offline, in the prepared attempt alongside the server draft otherwise.
  const saveAnswer = (questionId: string, optionId: string): Promise<unknown> => {
    if (!attempt?.id) return Promise.resolve();
    if (isOfflineMode) return saveOfflineAnswer(attempt.id, questionId, optionId);
    return offline.saveAnswer(attempt.id, questionId, optionId);
  };

  return {
    attempt,
    questions,
    questionsResponse: questionsQuery.data ?? null,
    isOfflineMode,
    isLoading:
      !isOfflineMode &&
      (attemptQuery.isPending ||
        (Boolean(onlineAttempt?.id) &&
          !bundledQuestions?.length &&
          questionsQuery.isLoading)),
    error: isOfflineMode ? null : attemptQuery.error ?? questionsQuery.error,
    refetch: async () => {
      if (isOfflineMode) return;
      await attemptQuery.refetch();
      // A disabled questions query still resolves its `queryFn` on refetch, so
      // only retry it when the start response did not already carry the set.
      if (onlineAttempt?.id && !bundledQuestions?.length) {
        await questionsQuery.refetch();
      }
    },
    saveDraft: saveDraftMutation.mutate,
    isSavingDraft: saveDraftMutation.isPending,
    saveAnswer,
    submit,
    isSubmitting: isOfflineMode ? false : submitMutation.isPending,
  };
};
