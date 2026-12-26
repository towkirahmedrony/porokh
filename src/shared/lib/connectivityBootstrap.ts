import {
  bindNativeNetworkListeners,
  reportNetworkFailure,
  reportNetworkSuccess,
} from './networkStatus';
import { probeReachability } from './reachability';

/**
 * Starts the connectivity listeners and a probe on resume.
 *
 * Binding is fire-and-forget: on the web the Capacitor plugin is a no-op, and a
 * failure to bind must never break startup. On resume (native) we re-run the
 * reachability probe because a phone can come back with a stale `navigator`
 * state after being backgrounded on a dead network.
 */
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
