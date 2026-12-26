import {
  bindNativeNetworkListeners,
  getConnectionIssue,
  reportNetworkFailure,
  reportNetworkSuccess,
  subscribeConnectionIssue,
} from './networkStatus';
import { probeReachability } from './reachability';

/**
 * Starts the connectivity listeners and a probe on resume.
 *
 * Binding is fire-and-forget: on the web the Capacitor plugin is a no-op, and a
 * failure to bind must never break startup. On resume (native) we re-run the
 * reachability probe because a phone can come back with a stale `navigator`
 * state after being backgrounded on a dead network.
 *
 * While a request-level issue (`slow` / `server_error`) is active, a bounded
 * background probe runs until the server answers again, then clears the banner
 * on its own — so a transient 5xx or a Render cold start cannot leave a stale
 * "server problem" notice on screen once the API is healthy.
 */
const RECOVERY_PROBE_MS = 5000;
let recoveryTimer: ReturnType<typeof setInterval> | null = null;

const stopRecovery = () => {
  if (recoveryTimer) {
    clearInterval(recoveryTimer);
    recoveryTimer = null;
  }
};

const startRecovery = () => {
  if (recoveryTimer) return;
  recoveryTimer = setInterval(() => {
    const issue = getConnectionIssue();
    // `session_expired` needs a re-login, not a reachability probe.
    if (!issue || issue === 'session_expired') {
      stopRecovery();
      return;
    }
    void probeReachability().then((result) => {
      if (result === 'reachable') {
        reportNetworkSuccess();
        stopRecovery();
      }
    });
  }, RECOVERY_PROBE_MS);
};

export const initConnectivity = (): void => {
  void bindNativeNetworkListeners();

  if (typeof window !== 'undefined') {
    const recheck = () => {
      void probeReachability().then((result) => {
        if (result === 'reachable') reportNetworkSuccess();
        else reportNetworkFailure();
      });
    };

    window.addEventListener('online', recheck);

    // Start probing whenever a transient failure banner is raised.
    subscribeConnectionIssue(() => {
      const issue = getConnectionIssue();
      if (issue && issue !== 'session_expired') startRecovery();
      else stopRecovery();
    });

    void import('@capacitor/app')
      .then(({ App }) => {
        void App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) recheck();
        });
      })
      .catch(() => {
        // Web build or plugin unavailable; nothing to bind.
      });
  }
};
