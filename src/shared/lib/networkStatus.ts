/**
 * App-wide connectivity signal.
 *
 * `navigator.onLine` alone is not evidence of reachability: a device can be
 * joined to a Wi-Fi network with no route, and an Android WebView reports that
 * as online. This store therefore tracks two things separately:
 *
 *  - the *link* (`status`): is there a network at all. Set by the browser's
 *    online/offline events, the Capacitor Network plugin on native, and by a
 *    confirmed failed reachability probe. It is never set by a timeout or a 5xx
 *    response on its own — those are server/request problems, not "no internet".
 *  - the *problem* (`issue`): what a failed request actually looked like —
 *    `slow` (a timeout, typical of a Render cold start), `server_error` (a 5xx
 *    answer) or `session_expired` (a 401). The UI uses this to say the right
 *    thing instead of showing "no internet" for everything.
 *
 * Any successful HTTP response, a successful probe, or the browser's online
 * event clears the offline link and the issue again. The UI only uses this to
 * *explain* what it is showing; it never gates rendering, because cached
 * content must stay usable.
 */
export type NetworkStatus = 'online' | 'offline';

/** A request-level problem that is not "the device has no network". */
export type ConnectionIssue = 'slow' | 'server_error' | 'session_expired';

const listeners = new Set<() => void>();
const issueListeners = new Set<() => void>();

const readNavigatorStatus = (): NetworkStatus => {
  if (typeof navigator === 'undefined') return 'online';
  return navigator.onLine === false ? 'offline' : 'online';
};

let current: NetworkStatus = readNavigatorStatus();
let currentIssue: ConnectionIssue | null = null;

const emit = (set: Set<() => void>) => {
  set.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.warn('Network status listener failed:', error);
    }
  });
};

const setStatus = (next: NetworkStatus) => {
  if (next === current) return;
  current = next;
  emit(listeners);
};

const setIssue = (next: ConnectionIssue | null) => {
  if (next === currentIssue) return;
  currentIssue = next;
  emit(issueListeners);
};

export const getNetworkStatus = (): NetworkStatus => current;

export const getConnectionIssue = (): ConnectionIssue | null => currentIssue;

export const subscribeNetworkStatus = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const subscribeConnectionIssue = (
  listener: () => void
): (() => void) => {
  issueListeners.add(listener);
  return () => {
    issueListeners.delete(listener);
  };
};

/** The link is confirmed dead: no response was possible at all. */
export const reportNetworkFailure = (): void => {
  setStatus('offline');
};

/** The device has a live link again, or a request succeeded. */
export const reportNetworkSuccess = (): void => {
  setIssue(null);
  setStatus(readNavigatorStatus());
};

/**
 * Classification of a failed request that DID reach the network layer. These
 * never mark the device offline — the server answered or was slow, the link is
 * fine.
 */
export const reportConnectionIssue = (issue: ConnectionIssue): void => {
  setIssue(issue);
};

/** A subsequent success clears whatever problem was last shown. */
export const clearConnectionIssue = (): void => {
  setIssue(null);
};

/** Called by the reachability probe once it has an answer. */
export const reportReachability = (reachable: boolean): void => {
  if (reachable) {
    reportNetworkSuccess();
  } else {
    setIssue(null);
    setStatus('offline');
  }
};

/**
 * Binds the browser events once per page load. Safe to call repeatedly; the
 * first call installs the listeners.
 */
let bound = false;
export const bindNetworkStatusListeners = (): void => {
  if (bound || typeof window === 'undefined') return;
  bound = true;

  const handleOnline = () => setStatus('online');
  const handleOffline = () => setStatus('offline');

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
};

bindNetworkStatusListeners();

/**
 * Native binding. On Android the WebView's `navigator.onLine` can stay `true`
 * after the radio drops, so the Capacitor Network plugin is the authoritative
 * source there. Imported lazily so the web build and the unit tests never pay
 * for it.
 */
export const bindNativeNetworkListeners = async (): Promise<void> => {
  if (typeof window === 'undefined') return;

  try {
    const [{ Capacitor }, { Network }] = await Promise.all([
      import('@capacitor/core'),
      import('@capacitor/network'),
    ]);

    if (!Capacitor.isNativePlatform()) return;

    const apply = (connected: boolean) => {
      if (connected) {
        setIssue(null);
        setStatus('online');
      } else {
        setIssue(null);
        setStatus('offline');
      }
    };

    try {
      const status = await Network.getStatus();
      apply(status.connected);
    } catch {
      // No native status yet; the browser listeners still cover it.
    }

    await Network.addListener('networkStatusChange', (status) => {
      apply(status.connected);
    });
  } catch {
    // The plugin is missing or the platform is web; the browser events remain.
  }
};
