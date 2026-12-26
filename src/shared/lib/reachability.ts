import { resolveApiBaseUrl } from './apiConfig';

/**
 * A real reachability check, independent of `navigator.onLine`.
 *
 * A phone on a WiFi network with no route, a captive portal, or an Android
 * WebView that simply reports "online" all look connected to the OS. This probe
 * asks the backend itself, over a short timeout, whether the app can actually
 * be reached. It only ever hits the cheap `/health/live` endpoint, which never
 * touches the database, so a slow or down database cannot masquerade as an
 * offline device.
 *
 * Failures never throw: a probe that cannot complete is reported as
 * `unreachable` so callers can decide (and never accidentally crash a screen).
 */

export type ReachabilityResult = 'reachable' | 'unreachable';

export interface ReachabilityOptions {
  timeoutMs?: number;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

/** Bound for the probe; long enough for a Render cold start, short enough for UI. */
export const REACHABILITY_TIMEOUT_MS = 6000;

/**
 * The health endpoint lives at the API origin, outside the `/api/v1` prefix.
 * `resolveApiBaseUrl()` returns `.../api/v1`, so the origin is derived from it
 * instead of assuming a literal host.
 */
const healthUrl = (baseUrl?: string): string | null => {
  try {
    const resolved = baseUrl ?? resolveApiBaseUrl();
    const origin = new URL(resolved).origin;
    return `${origin}/health/live`;
  } catch {
    return null;
  }
};

export const probeReachability = async (
  options: ReachabilityOptions = {}
): Promise<ReachabilityResult> => {
  const url = healthUrl(options.baseUrl);
  if (!url) return 'unreachable';

  const fetchImpl =
    options.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch : undefined);
  if (!fetchImpl) return 'unreachable';

  const timeoutMs = options.timeoutMs ?? REACHABILITY_TIMEOUT_MS;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs)
    : null;

  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });

    // Any HTTP answer proves we reached the server. A 5xx is a server problem,
    // not a connectivity one, so it still counts as reachable here.
    return response.status > 0 ? 'reachable' : 'unreachable';
  } catch {
    return 'unreachable';
  } finally {
    if (timer) clearTimeout(timer);
  }
};
