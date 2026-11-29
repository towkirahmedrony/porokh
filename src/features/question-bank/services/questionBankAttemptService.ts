import { supabase } from '@/shared/lib/supabase';
import type {
  PastPaperAttempt,
  PastPaperAttemptBadge,
} from '../types/pastPaper';

/**
 * The student's own attempts on a past paper.
 *
 * Both reads are security-invoker functions the database already applies, so
 * the browser never sees another student's history and never reads
 * `exam_history` directly. Rows are validated field by field because the
 * generated database types have no entry for either function.
 */

type AttemptRpcError = { code?: string; message?: string } | null;
type AttemptRpcResult = { data: unknown; error: AttemptRpcError };

type AttemptRpcClient = {
  rpc(
    fn: 'get_my_paper_attempts',
    args: { p_exam_id: string }
  ): Promise<AttemptRpcResult>;
  rpc(
    fn: 'get_my_attempted_papers',
    args: { p_exam_ids: string[] }
  ): Promise<AttemptRpcResult>;
};

const attemptRpc = supabase as unknown as AttemptRpcClient;

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null;

const asNumber = (value: unknown): number => {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : 0;
};

const asInteger = (value: unknown): number => Math.trunc(asNumber(value));

const toAttempt = (raw: unknown): PastPaperAttempt | null => {
  const row = asRecord(raw);
  const historyId = asString(row?.history_id);
  if (!row || !historyId) return null;

  return {
    historyId,
    attemptNo: asInteger(row.attempt_no),
    isOriginal: row.is_original === true,
    score: asNumber(row.score),
    totalMarks: asNumber(row.total_marks),
    correctCount: asInteger(row.correct_count),
    wrongCount: asInteger(row.wrong_count),
    skippedCount: asInteger(row.skipped_count),
    timeTaken: asNumber(row.time_taken),
    submittedAt: asString(row.submitted_at),
  };
};

export async function fetchMyPaperAttempts(
  examId: string
): Promise<PastPaperAttempt[]> {
  if (!examId) return [];

  const { data, error } = await attemptRpc.rpc('get_my_paper_attempts', {
    p_exam_id: examId,
  });
  if (error) throw error;

  return asArray(data)
    .map(toAttempt)
    .filter((attempt): attempt is PastPaperAttempt => attempt !== null);
}

export async function fetchMyAttemptedPapers(
  examIds: string[]
): Promise<Record<string, PastPaperAttemptBadge>> {
  const ids = [...new Set(examIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return {};

  const { data, error } = await attemptRpc.rpc('get_my_attempted_papers', {
    p_exam_ids: ids,
  });
  if (error) throw error;

  const badges: Record<string, PastPaperAttemptBadge> = {};

  for (const raw of asArray(data)) {
    const row = asRecord(raw);
    const examId = asString(row?.exam_id);
    if (!row || !examId) continue;

    badges[examId] = {
      examId,
      attempts: Math.max(0, asInteger(row.attempts)),
      bestScore: asNumber(row.best_score),
      totalMarks: asNumber(row.total_marks),
      lastAttemptAt: asString(row.last_attempt_at),
    };
  }

  return badges;
}
