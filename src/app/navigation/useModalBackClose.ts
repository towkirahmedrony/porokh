import { useCallback, useEffect, useRef } from 'react';

import {
  hasModalEntryOnTop,
  pushModalHistoryEntry,
} from './modalBackEntry';

/**
 * Make browser Back close an overlay before it leaves the page.
 *
 * Returns the close action for the overlay's own button. It pops the extra
 * history entry first, so after the overlay is gone the next Back still leaves
 * the page instead of landing on a duplicate entry.
 *
 * Android hardware Back is handled separately by `useBackInterceptor`.
 */
export const useModalBackClose = (
  isOpen: boolean,
  onClose: () => void
): (() => void) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return undefined;

    pushModalHistoryEntry();

    // A POP that lands on a state without the marker is the user closing the
    // overlay with Back. The page itself never changes, so the page under the
    // overlay keeps its state (conversation, scroll, form).
    const handlePop = (): void => {
      if (hasModalEntryOnTop()) return;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [isOpen]);

  return useCallback(() => {
    if (hasModalEntryOnTop()) {
      // The POP handler closes the overlay once the entry is gone.
      window.history.back();
      return;
    }
    onCloseRef.current();
  }, []);
};
