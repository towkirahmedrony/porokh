import { useSyncExternalStore } from 'react';
import {
  getConnectionIssue,
  getNetworkStatus,
  subscribeConnectionIssue,
  subscribeNetworkStatus,
} from '../lib/networkStatus';

/**
 * Subscribes to the app-wide connectivity signal. Use it for messaging and
 * empty states only — never to gate rendering, so cached content stays visible.
 *
 * `issue` distinguishes a slow/cold-start server from a 5xx error from an
 * expired session, so the UI does not say "no internet" for every failure.
 */
export const useNetworkStatus = (): {
  status: 'online' | 'offline';
  isOnline: boolean;
  isOffline: boolean;
  issue: 'slow' | 'server_error' | 'session_expired' | null;
  isSlow: boolean;
  isServerError: boolean;
  isSessionExpired: boolean;
} => {
  const status = useSyncExternalStore(
    subscribeNetworkStatus,
    getNetworkStatus,
    getNetworkStatus
  );
  const issue = useSyncExternalStore(
    subscribeConnectionIssue,
    getConnectionIssue,
    getConnectionIssue
  );

  return {
    status,
    isOnline: status === 'online',
    isOffline: status === 'offline',
    issue,
    isSlow: issue === 'slow',
    isServerError: issue === 'server_error',
    isSessionExpired: issue === 'session_expired',
  };
};
