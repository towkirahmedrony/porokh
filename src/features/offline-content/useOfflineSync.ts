import { useEffect, useRef } from 'react';
import { useNetworkStatus } from '@/shared/hooks/useNetworkStatus';
import { syncPendingOfflineAttempts } from './offlineAttempt';

/**
 * Pushes queued offline attempts as soon as the device is online.
 *
 * Runs on mount and whenever connectivity comes back. A failed sync keeps the
 * local record — the next run (or the next app launch) tries again.
 */
export function useOfflineSync(userId: string | null | undefined): void {
  const { isOnline } = useNetworkStatus();
  const running = useRef(false);

  useEffect(() => {
    if (!userId || !isOnline || running.current) return;
    running.current = true;
    void syncPendingOfflineAttempts(userId)
      .catch(() => undefined)
      .finally(() => {
        running.current = false;
      });
  }, [userId, isOnline]);
}
