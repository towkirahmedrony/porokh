import axios, { InternalAxiosRequestConfig, AxiosError, AxiosResponse } from 'axios';
import { supabase } from './supabase';
import { getDeviceId } from '../utils/device';
import { getNativeVersion } from '../utils/nativeVersion';
import { resolveApiBaseUrl } from './apiConfig';
import { formatNetworkDiagnostic } from './networkDiagnostics';
import { reportNetworkFailure, reportNetworkSuccess } from './networkStatus';

const APP_VERSION = import.meta.env.VITE_APP_VERSION || '1.0.0';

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

const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 15000, 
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
        // 👈 প্রোডাকশনে কনসোল এরর হাইড করা হলো
        console.warn('Supabase session fetch error:', error.message);
      }
      
      if (session?.access_token && config.headers) {
        config.headers.Authorization = `Bearer ${session.access_token}`;
      }
    } catch (error) {
      if (import.meta.env.DEV) {
        // 👈 Typo ফিক্স এবং Dev Check
        console.error('Auth interceptor error:', error);
      }
    }
    return config;
  },
  (error: AxiosError) => {
    return Promise.reject(error);
  }
);

/**
 * Response Interceptor: Handle global errors like 401 Unauthorized
 */
apiClient.interceptors.response.use(
  (response: AxiosResponse) => {
    // Any answer proves the network works, even an error status.
    reportNetworkSuccess();

    // A successful metered start changed today's usage, so the cached access
    // payload is no longer authoritative. Announce it once, here, instead of
    // letting each screen invalidate its own copy.
    if (typeof window !== 'undefined' && consumesQuota(response.config)) {
      window.dispatchEvent(new CustomEvent('access:changed'));
    }

    return response;
  },
  (error: AxiosError) => {
    const accessPayload = error.response?.data as
      | { code?: string; details?: Record<string, unknown> }
      | undefined;
    const accessCode = accessPayload?.code;

    // Metered and premium rejections are surfaced app-wide so any screen can
    // open the correct paywall state without duplicating error parsing.
    if (
      error.response?.status === 403 &&
      (accessCode === 'FREE_LIMIT_REACHED' || accessCode === 'PREMIUM_REQUIRED')
    ) {
      window.dispatchEvent(
        new CustomEvent('access:error', {
          detail: { code: accessCode, details: accessPayload?.details ?? null },
        })
      );
    }

    if (error.response?.status === 403 && accessCode === 'ACCOUNT_SUSPENDED') {
      window.dispatchEvent(new CustomEvent('auth:suspended'));
    }

    if (!error.response) {
      // No response at all: DNS failure, timeout or no route. A 4xx/5xx answer
      // is deliberately excluded — the server is reachable, the request is not.
      reportNetworkFailure();
      if (import.meta.env.DEV) {
        console.warn('[api:network]', formatNetworkDiagnostic({ url: error.config?.url, method: error.config?.method }));
      }
    }

    if (error.response?.status === 401) {
      if (import.meta.env.DEV) {
        console.warn('Unauthorized request. Dispatching logout event.');
      }
      // Dispatch a custom event so the app (e.g., AuthProvider) can listen and force logout
      window.dispatchEvent(new CustomEvent('auth:unauthorized'));
    }
    return Promise.reject(error);
  }
);

export { apiClient };
export default apiClient;
