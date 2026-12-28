import { useEffect, useState } from 'react';

/**
 * Whether the app is in the foreground right now.
 *
 * Polling and other background work read this so a hidden tab or a backgrounded
 * Capacitor WebView stops scheduling requests, and a screen that comes back to
 * the front re-renders with `true` so its cadence resumes.
 */
const readVisibility = (): boolean =>
  typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';

export function useAppVisibility(): boolean {
  const [visible, setVisible] = useState<boolean>(readVisibility);

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const onChange = () => setVisible(readVisibility());
    document.addEventListener('visibilitychange', onChange);
    onChange();

    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

  return visible;
}
