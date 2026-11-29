import type { FeatureUsage } from '../types';

/**
 * The metered feature key the student app reads its free exam limit from.
 * The daily limit itself lives in `public.feature_quotas` and is edited from
 * the admin panel; nothing here may hold a default number.
 */
export const EXAM_START_FEATURE = 'exam_start';

export interface FreeExamQuota {
  /** Daily limit configured in the database; null when unlimited or unknown. */
  limit: number | null;
  /** Exams already counted against today's quota; null when unlimited or unknown. */
  used: number | null;
  /** `max(0, limit - used)`; null when unlimited or unknown. Never negative. */
  remaining: number | null;
  /**
   * Advisory only: whether the server should still accept a metered start.
   * The backend re-checks the limit on every start request, so this never
   * grants access on its own.
   */
  canStartFreeExam: boolean;
}

const EMPTY: FreeExamQuota = {
  limit: null,
  used: null,
  remaining: null,
  canStartFreeExam: true,
};

/** Reads a count from the payload, rejecting NaN/negative/non-numeric values. */
const readCount = (value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.trunc(value));
};

/**
 * Derives the free exam quota the UI shows from the authoritative
 * `get_quota_status` payload.
 *
 * - `max(0, limit - used)` is the same formula the database uses, so the
 *   profile counter and the exam-sheet remaining count can never disagree.
 * - A missing or disabled quota row is unmetered in the database, which is
 *   reported as unlimited rather than as a guessed limit.
 * - A malformed payload yields nulls; the UI shows an unknown state instead of
 *   inventing a number.
 */
export const deriveFreeExamQuota = (
  feature: FeatureUsage | undefined,
  options: { unlimited?: boolean } = {}
): FreeExamQuota => {
  if (options.unlimited) return EMPTY;
  if (!feature) return EMPTY;

  const limit = readCount(feature.limit);
  const used = readCount(feature.used);

  if (limit !== null && used !== null) {
    const remaining = Math.max(0, limit - used);
    return { limit, used, remaining, canStartFreeExam: remaining > 0 };
  }

  // Older payloads may omit `used`; the server-computed remaining still wins.
  const remaining = readCount(feature.remaining);
  if (remaining === null) {
    // Nothing usable in the payload: report unknown and do not block locally.
    // The server re-checks the limit on every start, so a payload problem can
    // never turn into a fabricated "0 exams left" for the student.
    return { ...EMPTY, limit, used, canStartFreeExam: true };
  }

  return { limit, used, remaining, canStartFreeExam: remaining > 0 };
};
