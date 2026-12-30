/**
 * App-wide guard for link and image long-press.
 *
 * An anchor that merely opens a page must not leak its destination: on Android
 * the WebView answers a long press with a menu that shows and opens the URL, and
 * on desktop the same press starts a native drag of the link. Both are stopped
 * here, for anchors and images only, so ordinary text keeps its browser menu.
 */

/** Elements whose long press would expose a URL or start a drag. */
export const GUARDED_SELECTOR = 'a[href], img, [data-pk-no-link-preview]';

const STOPPED_EVENTS = ['contextmenu', 'dragstart'] as const;

/** Whether an element (or the one it sits in) is a guarded target. */
export const isGuardedTarget = (target: unknown): boolean => {
  if (!target || typeof target !== 'object') return false;

  const element = target as { closest?: (selector: string) => unknown };
  if (typeof element.closest !== 'function') return false;

  return Boolean(element.closest(GUARDED_SELECTOR));
};

const stopGuarded = (event: Event): void => {
  if (!isGuardedTarget(event.target)) return;
  event.preventDefault();
};

let installed = false;

/**
 * Install the guards on `document`. Idempotent: calling it twice adds nothing,
 * and a press on a protected page cannot stack duplicate listeners.
 */
export const installInteractionGuard = (): void => {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  for (const type of STOPPED_EVENTS) {
    document.addEventListener(type, stopGuarded, { capture: true, passive: false });
  }
};

/** Test-only reset. */
export const resetInteractionGuardForTests = (): void => {
  if (typeof document !== 'undefined') {
    for (const type of STOPPED_EVENTS) {
      document.removeEventListener(type, stopGuarded, true);
    }
  }
  installed = false;
};
