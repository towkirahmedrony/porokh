import { getOfflineContentStore } from './store';
import type { OfflineAttemptRecord, OfflinePaperRecord } from './types';

/**
 * Offline attempt logic: start, save an answer, grade, submit, sync.
 *
 * The attempt id is generated on the device so the server can deduplicate a
 * retry after a lost response. Grading here is for the student's own feedback;
 * the server grades again from its own copy and that result is the one that
 * counts.
 */

const newAttemptId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback for older WebViews: RFC4122 v4 shape.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = (Math.random() * 16) | 0;
    const value = char === 'x' ? random : (random & 0x3) | 0x8;
    return value.toString(16);
  });
};

export interface QuestionGrade {
  questionId: string;
  selected: string | null;
  correctOptionIds: string[];
  isCorrect: boolean;
  marks: number;
}

export const gradePaper = (
  paper: OfflinePaperRecord,
  answers: Record<string, string>
): { grades: QuestionGrade[]; score: number; total: number; correct: number; wrong: number; skipped: number } => {
  const questions = paper.payload.questions ?? [];
  const answerKey = new Map((paper.payload.answers ?? []).map((entry) => [entry.id, entry.correct_option_ids ?? []]));
  const negative = Number(paper.payload.paper?.negativeMarks ?? 0) || 0;

  const grades: QuestionGrade[] = [];
  let score = 0;
  let total = 0;
  let correct = 0;
  let wrong = 0;
  let skipped = 0;

  for (const question of questions) {
    const questionId = String(question.id);
    const marks = Number((question as any).marks ?? 1) || 1;
    total += marks;

    const selected = answers[questionId] ?? null;
    const correctOptionIds = answerKey.get(questionId) ?? [];
    const isCorrect = selected !== null && correctOptionIds.includes(selected);

    if (selected === null) {
      skipped += 1;
      score += 0;
    } else if (isCorrect) {
      correct += 1;
      score += marks;
    } else {
      wrong += 1;
      score -= marks * negative;
    }

    grades.push({ questionId, selected, correctOptionIds, isCorrect, marks });
  }

  return { grades, score: Number(score.toFixed(2)), total, correct, wrong, skipped };
};

export const startOfflineAttempt = async (input: {
  userId: string;
  paper: OfflinePaperRecord;
  nowMs?: number;
}): Promise<OfflineAttemptRecord> => {
  const now = input.nowMs ?? Date.now();
  const durationMin = Number(input.paper.payload.paper?.durationMin ?? 0);

  const attempt: OfflineAttemptRecord = {
    attemptId: newAttemptId(),
    userId: input.userId,
    paperId: input.paper.paperId,
    unitId: input.paper.unitId,
    status: 'in_progress',
    startedAt: now,
    deadlineAt: durationMin > 0 ? now + durationMin * 60_000 : null,
    submittedAt: null,
    answers: {},
    score: null,
    total: null,
    lastSyncAt: null,
    lastSyncError: null,
    syncAttempts: 0,
  };

  const store = await getOfflineContentStore();
  await store.putAttempt(attempt);
  return attempt;
};

/**
 * The attempt a student already has open on this paper, or a new one.
 *
 * One paper, one open attempt: leaving the exam and coming back resumes the
 * same id, so the queued submission can only ever sync once.
 */
export const resumeOrStartOfflineAttempt = async (
  userId: string,
  paper: OfflinePaperRecord
): Promise<OfflineAttemptRecord> => {
  const store = await getOfflineContentStore();
  const attempts = await store.listAttempts(userId);
  const open = attempts.find(
    (item) => item.paperId === paper.paperId && item.status === 'in_progress'
  );
  if (open) return open;

  return startOfflineAttempt({ userId, paper });
};

/** Saves one answer immediately — the whole point of an offline exam. */
export const saveOfflineAnswer = async (
  attemptId: string,
  questionId: string,
  optionId: string
): Promise<OfflineAttemptRecord | null> => {
  const store = await getOfflineContentStore();
  const attempt = await store.getAttempt(attemptId);
  if (!attempt || attempt.status !== 'in_progress') return attempt;

  const next: OfflineAttemptRecord = {
    ...attempt,
    answers: { ...attempt.answers, [questionId]: optionId },
  };
  await store.putAttempt(next);
  return next;
};

/** Grades locally so the student sees a result with no connection. */
export const submitOfflineAttemptLocally = async (
  attemptId: string
): Promise<OfflineAttemptRecord | null> => {
  const store = await getOfflineContentStore();
  const attempt = await store.getAttempt(attemptId);
  if (!attempt) return null;
  if (attempt.status !== 'in_progress') return attempt;

  const paper = await store.getPaper(attempt.paperId);
  if (!paper) return attempt;

  const graded = gradePaper(paper, attempt.answers);
  const next: OfflineAttemptRecord = {
    ...attempt,
    status: 'submitted',
    submittedAt: Date.now(),
    score: graded.score,
    total: graded.total,
  };

  await store.putAttempt(next);
  return next;
};

export interface SyncOutcome {
  attemptId: string;
  synced: boolean;
  error?: string;
}

/** One attempt, pushed to the server. Injectable so the flow can be tested. */
export type OfflineSubmit = (attempt: OfflineAttemptRecord) => Promise<void>;

const postOfflineAttempt: OfflineSubmit = async (attempt) => {
  // Loaded on demand: the grading helpers in this module stay importable in
  // tests, where no Supabase environment exists.
  const { default: apiClient } = await import('@/shared/lib/apiClient');
  await apiClient.post('/exams/user/offline-attempts', {
    attempt_id: attempt.attemptId,
    exam_id: attempt.paperId,
    answers: attempt.answers,
    time_taken: Math.max(
      0,
      Math.round(((attempt.submittedAt ?? Date.now()) - attempt.startedAt) / 1000)
    ),
    is_timeout: attempt.deadlineAt !== null && Date.now() > attempt.deadlineAt,
  });
};

/** The run in flight, so a second caller waits instead of posting again. */
let syncInFlight: Promise<SyncOutcome[]> | null = null;

/**
 * Pushes one attempt to the server. The local copy is removed only when the
 * server confirms it — a failed sync keeps the record for the next attempt.
 */
export const syncOfflineAttempt = async (
  attempt: OfflineAttemptRecord,
  submit: OfflineSubmit = postOfflineAttempt
): Promise<SyncOutcome> => {
  const store = await getOfflineContentStore();

  try {
    await submit(attempt);

    // Only a confirmed answer removes the local record: a failed sync keeps it
    // for the next run, and the server's attempt_id check absorbs a retry.
    await store.deleteAttempt(attempt.attemptId);
    return { attemptId: attempt.attemptId, synced: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'SYNC_FAILED';
    await store.putAttempt({
      ...attempt,
      lastSyncAt: Date.now(),
      lastSyncError: message,
      syncAttempts: attempt.syncAttempts + 1,
    });
    return { attemptId: attempt.attemptId, synced: false, error: message };
  }
};

/**
 * Syncs every submitted attempt of this user, oldest first.
 *
 * One run at a time: the exam page and the unit card both ask on reconnect, and
 * a second run while the first is in flight would post the same attempt twice.
 */
export const syncPendingOfflineAttempts = async (
  userId: string,
  submit: OfflineSubmit = postOfflineAttempt
): Promise<SyncOutcome[]> => {
  if (syncInFlight) return syncInFlight;

  const run = (async (): Promise<SyncOutcome[]> => {
    const store = await getOfflineContentStore();
    const attempts = (await store.listAttempts(userId))
      .filter((attempt) => attempt.status === 'submitted')
      .sort((a, b) => (a.submittedAt ?? 0) - (b.submittedAt ?? 0));

    const outcomes: SyncOutcome[] = [];
    for (const attempt of attempts) {
      outcomes.push(await syncOfflineAttempt(attempt, submit));
    }
    return outcomes;
  })();

  syncInFlight = run;
  try {
    return await run;
  } finally {
    syncInFlight = null;
  }
};
