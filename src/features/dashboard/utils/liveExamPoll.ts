/**
 * How often the Home screen checks whether a timed exam is live.
 *
 * The flag only changes when an admin publishes a paper or a paper's window
 * opens/closes; a one-minute poll spent a request per minute per open app for
 * an answer that almost never changes. Three minutes is still well inside the
 * window an exam opens, and the check only runs while the app is in front.
 */
export const LIVE_EXAM_POLL_MS = 3 * 60 * 1000;

/** How long the previous answer stays fresh; also gates the focus refetch. */
export const LIVE_EXAM_STALE_MS = 2 * 60 * 1000;

/** `false` stops the interval (React Query) while the app is in the background. */
export const liveExamRefetchInterval = (visible: boolean): number | false =>
  visible ? LIVE_EXAM_POLL_MS : false;
