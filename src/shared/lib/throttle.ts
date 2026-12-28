/**
 * A small "at most once per interval" gate for work that is triggered by
 * lifecycle events (app resume, focus, visibility).
 *
 * `allow()` answers true at most once per interval and records the moment it
 * did; `mark()` records a run that was triggered by something else (an explicit
 * refresh) so the next lifecycle event does not duplicate it.
 */
export interface Throttle {
  allow(now?: number): boolean;
  mark(now?: number): void;
  reset(): void;
}

export const createThrottle = (intervalMs: number): Throttle => {
  let last = Number.NEGATIVE_INFINITY;

  return {
    allow(now: number = Date.now()): boolean {
      if (now - last < intervalMs) return false;
      last = now;
      return true;
    },
    mark(now: number = Date.now()): void {
      last = now;
    },
    reset(): void {
      last = Number.NEGATIVE_INFINITY;
    },
  };
};
