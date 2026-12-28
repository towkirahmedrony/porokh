/**
 * Background prefetch scheduler.
 *
 * Screens keep their own caching (IndexedDB collections and the React Query
 * cache). This module only decides *when* a read that is not needed for the
 * visible screen may run: after first paint, while the browser is idle, two at
 * a time, and never on a metered or very slow connection.
 *
 * Rules:
 *  - work starts from an idle callback, so it can never delay rendering or a
 *    user interaction;
 *  - at most two tasks run at once, and tasks run in priority order;
 *  - a task key is never queued twice, and a finished key is not queued again
 *    in the same session;
 *  - a failed task is retried once after a five minute floor, then dropped;
 *  - everything scheduled for an account is cancelled on sign-out, and a new
 *    owner (account switch) starts from an empty queue.
 */

export type PrefetchPriority = 1 | 2 | 3;

export interface PrefetchTask {
  /** Stable id, e.g. `prefetch:papers`. Also the de-duplication key. */
  key: string;
  /** 1 runs first. Lower number = earlier. */
  priority: PrefetchPriority;
  /** The read itself. Must not throw for network failures — they are caught. */
  run: () => Promise<unknown>;
  /** Checked right before running; false skips the task for this attempt. */
  when?: () => boolean;
}

interface QueueEntry {
  task: PrefetchTask;
  order: number;
  attempts: number;
  nextAttemptAt: number;
}

const MAX_CONCURRENCY = 2;
const MAX_ATTEMPTS = 2;
const RETRY_DELAY_MS = 5 * 60 * 1000;
/** Fallback delay when `requestIdleCallback` is missing. */
const IDLE_FALLBACK_MS = 1;

let queue: QueueEntry[] = [];
let completed = new Set<string>();
let running = 0;
let order = 0;
let ownerId: string | null = null;
let idleHandle: { kind: 'idle' | 'timeout'; id: number } | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

type IdleWindow = Window & {
  requestIdleCallback?: (
    callback: (deadline: { timeRemaining: () => number }) => void,
    options?: { timeout: number }
  ) => number;
  cancelIdleCallback?: (id: number) => void;
};

const cancelIdle = (): void => {
  if (!idleHandle) return;
  if (idleHandle.kind === 'idle') (window as IdleWindow).cancelIdleCallback?.(idleHandle.id);
  else clearTimeout(idleHandle.id);
  idleHandle = null;
};

const runOnIdle = (callback: () => void): void => {
  if (typeof window === 'undefined') {
    // No browser (tests): a zero-delay timer keeps the same "after the current
    // work" semantics without needing `window`.
    const id = setTimeout(callback, 0) as unknown as number;
    idleHandle = { kind: 'timeout', id };
    return;
  }

  const idleWindow = window as IdleWindow;
  if (idleWindow.requestIdleCallback) {
    const id = idleWindow.requestIdleCallback(() => callback(), { timeout: 4000 });
    idleHandle = { kind: 'idle', id };
    return;
  }
  const id = window.setTimeout(callback, IDLE_FALLBACK_MS);
  idleHandle = { kind: 'timeout', id };
};

/**
 * True when background downloads should not start: data saver on, a 2G-class
 * connection, or no connectivity at all.
 */
export const isBackgroundDataAllowed = (): boolean => {
  if (typeof navigator === 'undefined') return true;
  if (navigator.onLine === false) return false;

  const connection = (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;

  if (!connection) return true;
  if (connection.saveData === true) return false;

  const type = connection.effectiveType ?? '';
  return type !== 'slow-2g' && type !== '2g';
};

const nextEntry = (): QueueEntry | undefined => {
  const now = Date.now();
  const due = queue.filter((entry) => entry.nextAttemptAt <= now);
  if (due.length === 0) return undefined;

  due.sort((a, b) => a.task.priority - b.task.priority || a.order - b.order);
  const chosen = due[0];
  queue = queue.filter((entry) => entry !== chosen);
  return chosen;
};

const pump = (): void => {
  idleHandle = null;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
  if (!isBackgroundDataAllowed()) return;

  while (running < MAX_CONCURRENCY) {
    const entry = nextEntry();
    if (!entry) break;

    if (entry.task.when && !entry.task.when()) {
      // Not schedulable yet (its inputs are not ready). Not marked completed,
      // so a later schedule() call can pick it up again.
      continue;
    }

    running += 1;
    void entry.task
      .run()
      .then(() => {
        completed.add(entry.task.key);
      })
      .catch((error) => {
        entry.attempts += 1;
        if (entry.attempts < MAX_ATTEMPTS) {
          entry.nextAttemptAt = Date.now() + RETRY_DELAY_MS;
          queue.push(entry);
          scheduleRetry();
        } else {
          // Give up quietly: a prefetch failure is never shown.
          completed.add(entry.task.key);
        }
        console.warn('[prefetch] background read failed:', entry.task.key, error);
      })
      .finally(() => {
        running -= 1;
        scheduleNext();
      });
  }
};

const scheduleNext = (): void => {
  if (idleHandle) return;
  if (running >= MAX_CONCURRENCY) return;
  if (queue.length === 0) return;
  runOnIdle(pump);
};

/**
 * A failed task waits for its floor before a retry; the timer only re-arms the
 * same idle slot, so nothing runs on a visible-busy moment.
 */
const scheduleRetry = (): void => {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    scheduleNext();
  }, RETRY_DELAY_MS);
};

/**
 * Queue background reads for the signed-in account.
 *
 * Passing a different `userId` than the one currently owning the queue drops the
 * previous account's pending work, so one student's session never prefetches on
 * another student's device time.
 */
let wakeBound = false;
const bindWakeUps = (): void => {
  if (wakeBound || typeof document === 'undefined') return;
  wakeBound = true;
  // A pump that was skipped because the app was hidden or offline is retried
  // when the app becomes visible again or the connection returns.
  const wake = () => {
    if (document.visibilityState === 'visible' && isBackgroundDataAllowed()) scheduleNext();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
};

export const schedulePrefetch = (
  tasks: PrefetchTask[],
  options: { userId?: string | null } = {}
): void => {
  const userId = options.userId ?? null;

  if (ownerId !== null && userId !== ownerId) cancelPrefetches();
  ownerId = userId;
  bindWakeUps();

  let added = false;
  for (const task of tasks) {
    if (completed.has(task.key)) continue;
    if (queue.some((entry) => entry.task.key === task.key)) continue;
    order += 1;
    queue.push({ task, order, attempts: 0, nextAttemptAt: 0 });
    added = true;
  }

  if (added) scheduleNext();
};

/** Drop queued work and forget what already ran (sign-out, account switch). */
export const cancelPrefetches = (): void => {
  queue = [];
  completed = new Set();
  ownerId = null;
  cancelIdle();
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
};

/** Test/diagnostic view of the queue. */
export const prefetchState = () => ({
  queued: queue.map((entry) => entry.task.key),
  completed: [...completed],
  running,
  ownerId,
});
