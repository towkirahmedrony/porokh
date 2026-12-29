/**
 * Runtime active-exam state shared by the exam pages, the content-protection
 * hook and the exit-confirmation guard.
 *
 * A URL match alone cannot tell whether a student is taking an exam: group
 * battles share a route with their lobby, and submitted attempts stay mounted
 * until the result is shown. Exam pages register a session here for exactly
 * the window in which answers, timer and question position must be protected.
 */

export type ExamHistoryState = {
  idx?: number;
  key?: string;
  /** React Router stores navigate(..., { state }) under history.state.usr. */
  usr?: { __pkExamGuard?: string } | null;
  /** Also set directly when using replaceState on the current entry. */
  __pkExamGuard?: string;
} | null;

type Listener = (activeIds: string[]) => void;

const activeSessions = new Map<string, symbol>();
const listeners = new Set<Listener>();
let snapshot: string[] = [];

/** Exam URL and history index of the page before the exam sentinel. */
let examPath: string | null = null;
let examBaseIdx: number | null = null;

/** Only the one intentional POP we triggered is suppressed. */
let suppressedPop: {
  idx: number;
  callback?: () => void;
  timer: ReturnType<typeof setTimeout>;
} | null = null;

const emit = (): void => {
  snapshot = [...activeSessions.keys()];
  for (const listener of [...listeners]) {
    try {
      listener(snapshot);
    } catch {
      // A broken subscriber must never affect exam protection.
    }
  }
};

/**
 * Register an active exam session. Token-based so React StrictMode's
 * double-effects cannot make one mount release another mount's session.
 */
export const registerExamSession = (id: string): (() => void) => {
  if (!id) return () => undefined;

  if (!activeSessions.has(id)) {
    const token = Symbol(id);
    activeSessions.set(id, token);
    emit();

    return () => {
      if (activeSessions.get(id) !== token) return;
      activeSessions.delete(id);
      emit();
    };
  }

  return () => undefined;
};

/** Cached snapshot for useSyncExternalStore. */
export const getActiveExamSnapshot = (): string[] => snapshot;

export const hasActiveExamSession = (): boolean => activeSessions.size > 0;

export const subscribeExamProtection = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const setExamActivationContext = (path: string, baseIdx: number): void => {
  examPath = path;
  examBaseIdx = baseIdx;
};

export const getExamActivationPath = (): string | null => examPath;

export const getExamBaseIdx = (): number | null => examBaseIdx;

export const clearExamActivationContext = (): void => {
  examPath = null;
  examBaseIdx = null;
};

const clearSuppression = (): void => {
  if (!suppressedPop) return;
  clearTimeout(suppressedPop.timer);
  suppressedPop = null;
};

/**
 * Suppress only the POP that lands on the expected history index (an
 * intentional navigate(-1) / (-2)). Any other POP is a real user Back and is
 * never swallowed, even if the expected POP never arrives.
 */
export const suppressNextExamPopTo = (
  expectedIdx: number,
  onPop?: () => void
): void => {
  clearSuppression();
  suppressedPop = {
    idx: expectedIdx,
    callback: onPop,
    timer: setTimeout(clearSuppression, 3000),
  };
};

/** Returns true when this POP was the expected intentional one. */
export const consumeExamPopSuppressionFor = (idx: number | null): boolean => {
  if (!suppressedPop) return false;
  if (suppressedPop.idx !== idx) {
    clearSuppression();
    return false;
  }

  const callback = suppressedPop.callback;
  clearSuppression();
  callback?.();
  return true;
};

export const readExamHistoryState = (): ExamHistoryState => {
  if (typeof window === 'undefined') return null;
  return (window.history.state as ExamHistoryState) ?? null;
};

export const readExamHistoryIdx = (): number => {
  const idx = readExamHistoryState()?.idx;
  return typeof idx === 'number' ? Math.max(0, idx) : 0;
};

export const getExamGuardMarker = (state: ExamHistoryState): string | undefined =>
  state?.__pkExamGuard ?? state?.usr?.__pkExamGuard ?? undefined;

export const withExamGuardMarkerCleared = (
  state: ExamHistoryState
): ExamHistoryState => {
  if (!state) return state;
  return {
    ...state,
    __pkExamGuard: undefined,
    usr: state.usr ? { ...state.usr, __pkExamGuard: undefined } : state.usr,
  };
};

/**
 * Whether a POP arriving while an exam is active is an exit attempt that needs
 * confirmation. An active exam keeps a guarded sentinel entry at the top of
 * history; Back from that sentinel lands on the exam URL without the marker.
 * Landing on a guarded entry (Forward) is not an exit attempt.
 */
/**
 * While an exam session is running, any POP that does not land on a guarded
 * entry is an exit attempt (including a rapid second Back that overshoots the
 * exam URL). Landing on a guarded entry (Forward) is not.
 */
export const shouldConfirmExamExit = ({
  activeExamIds,
  historyState,
}: {
  activeExamIds: string[];
  historyState: ExamHistoryState;
}): boolean => {
  const marker = getExamGuardMarker(historyState);
  return (
    activeExamIds.length > 0 &&
    (marker === undefined || !activeExamIds.includes(marker))
  );
};

/** Steps from the current entry back to the page before the exam. */
export const examExitBackSteps = (
  currentIdx: number,
  baseIdx: number | null
): number => currentIdx - (baseIdx ?? 0) + 1;

/** True when that many Back steps stay inside the app history. */
export const canStepBackForExamExit = (
  currentIdx: number,
  steps: number
): boolean => currentIdx - steps >= 0;

/** Test-only reset. */
export const resetExamProtectionForTests = (): void => {
  activeSessions.clear();
  listeners.clear();
  snapshot = [];
  examPath = null;
  examBaseIdx = null;
  clearSuppression();
};
