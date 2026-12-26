import axios, {
  AxiosError,
  AxiosResponse,
  InternalAxiosRequestConfig,
} from 'axios';
import { supabase } from './supabase';
import { getDeviceId } from '../utils/device';
import { getNativeVersion } from '../utils/nativeVersion';
import { resolveApiBaseUrl } from './apiConfig';
import { buildNetworkDiagnostic, formatNetworkDiagnostic } from './networkDiagnostics';
import { probeReachability } from './reachability';
import { recordRequest } from './requestLog';
import {
  reportConnectionIssue,
  reportNetworkFailure,
  reportNetworkSuccess,
} from './networkStatus';

const APP_VERSION = import.meta.env.VITE_APP_VERSION || '1.0.0';

/**
 * Request budget. A Render free-plan cold start can take tens of seconds; the
 * default timeout must be long enough to survive one without falsely looking
 * like a dead network. A timeout is reported as a *slow* connection, never as
 * offline, and the reachability probe decides whether the link is really gone.
 */
const REQUEST_TIMEOUT_MS = 20000;
const MAX_RETRIES = 2;
const RETRY_BASE_MS = 600;
const RETRY_MAX_MS = 8000;

/**
 * Endpoints that consume a metered daily quota on success.
 *
 * The daily limit itself lives in the database (`feature_quotas`) and is
 * enforced by `consume_quota`; this list only tells the client when its cached
 * access payload became stale so every screen refetches the same numbers.
 */
const QUOTA_CONSUMING_PATHS = [
  '/exams/user/attempts/start',
  '/exams/user/practice/wrong',
  '/exams/user/practice/mistakes',
  '/exams/user/practice/retake',
  '/history/explorer/practice',
] as const;

const consumesQuota = (config?: InternalAxiosRequestConfig): boolean => {
  if (!config) return false;
  if ((config.method ?? 'get').toLowerCase() !== 'post') return false;
  const url = config.url ?? '';
  return QUOTA_CONSUMING_PATHS.some((path) => url.startsWith(path));
};

type RetryableConfig = InternalAxiosRequestConfig & {
  __retryCount?: number;
  __startedAt?: number;
};

const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: REQUEST_TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
    'x-app-version': APP_VERSION,
  },
});

/**
 * Request Interceptor: Auto inject Supabase session token & Device ID
 */
apiClient.interceptors.request.use(
  async (config: InternalAxiosRequestConfig) => {
    const retryConfig = config as RetryableConfig;
    if (retryConfig.__startedAt === undefined) {
      retryConfig.__startedAt =
        typeof performance !== 'undefined' ? performance.now() : Date.now();
    }

    try {
      if (config.headers) {
        config.headers['x-device-id'] = getDeviceId();
        // Only present inside the Android shell; lets the API enforce the
        // minimum supported APK version server-side as well.
        const nativeVersion = await getNativeVersion();
        if (nativeVersion) config.headers['x-native-version'] = nativeVersion;
      }

      const { data: { session }, error } = await supabase.auth.getSession();

      if (error && import.meta.env.DEV) {
        console.warn('Supabase session fetch error:', error.message);
      }

      if (session?.access_token && config.headers) {
        config.headers.Authorization = `Bearer ${session.access_token}`;
      }
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error('Auth interceptor error:', error);
      }
    }
    return config;
  },
  (error: AxiosError) => Promise.reject(error)
);

const isTimeoutError = (error: AxiosError): boolean =>
  error.code === 'ECONNABORTED' ||
  error.code === 'ETIMEDOUT' ||
  /timeout/i.test(error.message ?? '');

/** Only idempotent reads are retried; a POST could create a duplicate attempt. */
const isRetryableMethod = (config?: InternalAxiosRequestConfig): boolean => {
  const method = (config?.method ?? 'get').toLowerCase();
  return method === 'get' || method === 'head';
};

const isRetryableFailure = (error: AxiosError): boolean => {
  if (isTimeoutError(error)) return true;
  if (!error.response) return true; // transport failure
  return error.response.status >= 500;
};

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Response Interceptor: Handle global errors like 401 Unauthorized, retry
 * idempotent reads, and classify the failure instead of calling everything
 * "offline".
 */
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    // Any answer proves the network works, even an error status.
    reportNetworkSuccess();

    const successConfig = response.config as RetryableConfig;
    const diagnostic = buildNetworkDiagnostic({
      url: response.config?.url,
      method: response.config?.method,
      status: response.status,
      durationMs:
        successConfig.__startedAt !== undefined
          ? (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
            successConfig.__startedAt
          : 0,
    });
    recordRequest({
      at: Date.now(),
      method: diagnostic.method,
      path: diagnostic.path,
      status: response.status,
      durationMs: diagnostic.durationMs ?? 0,
      ok: response.status < 400,
    });

    if (typeof window !== 'undefined' && consumesQuota(response.config)) {
      window.dispatchEvent(new CustomEvent('access:changed'));
    }

    return response;
  },
  async (error: AxiosError) => {
    const config = error.config as RetryableConfig | undefined;
    const response = error.response;

    // Retry idempotent reads (timeout / transport / 5xx) with exponential
    // backoff and jitter. A 4xx is never retried.
    if (config && isRetryableMethod(config) && isRetryableFailure(error)) {
      const retryCount = config.__retryCount ?? 0;
      if (retryCount < MAX_RETRIES) {
        config.__retryCount = retryCount + 1;
        const backoff = Math.min(
          RETRY_BASE_MS * 2 ** retryCount,
          RETRY_MAX_MS
        );
        const jitter = Math.floor(Math.random() * 250);
        await delay(backoff + jitter);
        return apiClient.request(config);
      }
    }

    const accessPayload = response?.data as
      | { code?: string; details?: Record<string, unknown> }
      | undefined;
    const accessCode = accessPayload?.code;

    // Metered and premium rejections are surfaced app-wide so any screen can
    // open the correct paywall state without duplicating error parsing.
    if (
      response?.status === 403 &&
      (accessCode === 'FREE_LIMIT_REACHED' || accessCode === 'PREMIUM_REQUIRED')
    ) {
      window.dispatchEvent(
        new CustomEvent('access:error', {
          detail: { code: accessCode, details: accessPayload?.details ?? null },
        })
      );
    }

    if (response?.status === 403 && accessCode === 'ACCOUNT_SUSPENDED') {
      window.dispatchEvent(new CustomEvent('auth:suspended'));
    }

    if (response) {
      // The server answered — the device is definitely online.
      reportNetworkSuccess();

      if (response.status >= 500) {
        // 502/503/504 are the Render gateway while the free instance is
        // waking up or restarting — that is "slow/cold start", not a broken
        // server. A real 500 is the only true server-error signal.
        const isGatewayColdStart =
          response.status === 502 ||
          response.status === 503 ||
          response.status === 504;
        reportConnectionIssue(isGatewayColdStart ? 'slow' : 'server_error');
      } else if (response.status === 401) {
        reportConnectionIssue('session_expired');
      }
    } else if (isTimeoutError(error)) {
      // A timeout can simply be a Render cold start. Never claim "offline"
      // from a timeout alone; ask the server whether it is actually reachable.
      reportConnectionIssue('slow');
      void probeReachability().then((result) => {
        if (result === 'reachable') {
          reportNetworkSuccess();
          // keep the slow hint, but the link is not offline
          reportConnectionIssue('slow');
        } else {
          reportNetworkFailure();
        }
      });
    } else {
      // No response and not a timeout: a transport failure. Confirm with a
      // real probe before flipping the whole app to "offline".
      void probeReachability().then((result) => {
        if (result === 'reachable') {
          reportNetworkSuccess();
        } else {
          reportNetworkFailure();
        }
      });
    }

    if (response?.status === 401) {
      if (import.meta.env.DEV) {
        console.warn('Unauthorized request. Dispatching logout event.');
      }
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }

    const failedDiagnostic = buildNetworkDiagnostic({
      url: error.config?.url,
      method: error.config?.method,
      status: response?.status,
      code: error.code,
      durationMs:
        config?.__startedAt !== undefined
          ? (typeof performance !== 'undefined' ? performance.now() : Date.now()) -
            config.__startedAt
          : 0,
    });
    recordRequest({
      at: Date.now(),
      method: failedDiagnostic.method,
      path: failedDiagnostic.path,
      status: response?.status,
      code: error.code,
      durationMs: failedDiagnostic.durationMs ?? 0,
      ok: false,
    });

    if (!response && import.meta.env.DEV) {
      console.warn(
        '[api:network]',
        formatNetworkDiagnostic({
          url: error.config?.url,
          method: error.config?.method,
        })
      );
    }

    return Promise.reject(error);
  }
);

export { apiClient };
export default apiClient;
