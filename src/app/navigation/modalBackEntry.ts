/**
 * Browser-Back support for overlays that are plain React state (an image
 * preview, a sheet). The browser history knows nothing about them, so without
 * an extra entry Back would leave the page while the overlay is still open.
 *
 * The overlay pushes one history entry when it opens. A POP that lands on a
 * state without the marker is the user closing the overlay with Back, and the
 * overlay closes instead of the page changing.
 */

export const MODAL_HISTORY_MARKER = '__pkModal';

export type ModalHistoryState = {
  idx?: unknown;
  key?: unknown;
  usr?: unknown;
  [MODAL_HISTORY_MARKER]?: unknown;
} | null;

/** Whether a history state belongs to an open overlay entry. */
export const hasModalHistoryEntry = (state: unknown): boolean =>
  Boolean(
    state &&
      typeof state === 'object' &&
      (state as Record<string, unknown>)[MODAL_HISTORY_MARKER]
  );

/**
 * The state for a new overlay entry: same React Router fields (so the router
 * keeps reading the right index), one index higher, marker added.
 */
export const modalEntryState = (
  state: unknown
): Record<string, unknown> => {
  const base =
    state && typeof state === 'object'
      ? (state as Record<string, unknown>)
      : {};
  const idx = typeof base.idx === 'number' ? base.idx : 0;

  return { ...base, idx: idx + 1, [MODAL_HISTORY_MARKER]: true };
};

/** Push the overlay entry once; returns false when one is already on top. */
export const pushModalHistoryEntry = (): boolean => {
  if (typeof window === 'undefined') return false;

  const current = window.history.state as ModalHistoryState;
  if (hasModalHistoryEntry(current)) return false;

  window.history.pushState(modalEntryState(current), '', window.location.href);
  return true;
};

/** Whether the entry currently on top belongs to an open overlay. */
export const hasModalEntryOnTop = (): boolean => {
  if (typeof window === 'undefined') return false;
  return hasModalHistoryEntry(window.history.state);
};
