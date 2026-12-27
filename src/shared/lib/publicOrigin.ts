import { Capacitor } from '@capacitor/core';

/**
 * Canonical public origin of the Porokh website.
 *
 * Shared links and Supabase redirects must be reachable from a browser, not
 * just from the device that created them.
 */
export const PRODUCTION_WEB_ORIGIN = 'https://porokh.pages.dev';

export interface PublicOriginOptions {
  /** True inside the Capacitor shell (Android/iOS). */
  isNative?: boolean;
  /** The current document origin; ignored for native builds. */
  currentOrigin?: string | null;
  /** Override for tests or an explicitly configured deployment. */
  productionOrigin?: string;
}

const stripTrailingSlashes = (value: string): string => value.trim().replace(/\/+$/, '');

/**
 * `https://localhost` (Android) and `capacitor://localhost` (iOS) are WebView
 * internals; no browser or email client can reach them. A plain localhost dev
 * origin is equally unusable in a shared link, so both fall back to the
 * production website.
 */
const isUnreachableOrigin = (value: string): boolean => {
  if (!value) return true;

  try {
    const url = new URL(value);
    if (url.protocol === 'capacitor:') return true;
    return (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '[::1]'
    );
  } catch {
    return true;
  }
};

/**
 * Resolve the public origin for shared links and auth redirects.
 *
 * Native Capacitor builds always use the production website. Web deployments
 * keep their own origin, so previews and staging links stay on the deployment
 * that generated them; unusable or missing origins fall back to production.
 */
export const resolvePublicOrigin = (options: PublicOriginOptions = {}): string => {
  const production = stripTrailingSlashes(options.productionOrigin ?? PRODUCTION_WEB_ORIGIN);
  if (options.isNative) return production;

  const current = stripTrailingSlashes(options.currentOrigin ?? '');
  return isUnreachableOrigin(current) ? production : current;
};

/** Resolve the public origin from the running app. */
export const getPublicOrigin = (): string =>
  resolvePublicOrigin({
    isNative: Capacitor.isNativePlatform(),
    currentOrigin: typeof window !== 'undefined' ? window.location.origin : '',
  });

/** Build an absolute URL on the resolved public origin. */
export const buildPublicUrl = (path: string, options?: PublicOriginOptions): string => {
  const origin = resolvePublicOrigin(options);
  const suffix = path.startsWith('/') ? path : `/${path}`;
  return `${origin}${suffix}`;
};
