import React from 'react';
import { CloudOff, Loader2, ServerCrash } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { useNetworkStatus } from '@/shared/hooks/useNetworkStatus';

/**
 * Slim, non-blocking connectivity notice.
 *
 * It never covers content: the dashboard below stays fully usable with its
 * cached data. It exists so a user understands why some numbers may be older
 * than usual, instead of assuming the app is broken.
 *
 * The three states are deliberately distinct:
 *  - offline       : no link (amber)
 *  - slow          : a timeout, typically a Render cold start (amber, spinner)
 *  - server_error  : the server answered 5xx (rose)
 */
const OfflineBanner: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { t } = useLanguage();
  const { isOffline, isSlow, isServerError } = useNetworkStatus();

  if (isOffline) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-amber-700 dark:text-amber-300 ${className}`}
      >
        <CloudOff size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p className="font-['Noto_Sans_Bengali'] text-xs leading-5 text-text-primary">
          <span className="font-bold">{t('offline.bannerTitle')}</span>
          {' — '}
          {t('offline.bannerBody')}
        </p>
      </div>
    );
  }

  if (isSlow) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-amber-700 dark:text-amber-300 ${className}`}
      >
        <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
        <p className="font-['Noto_Sans_Bengali'] text-xs leading-5 text-text-primary">
          <span className="font-bold">{t('offline.slowTitle')}</span>
          {' — '}
          {t('offline.slowBody')}
        </p>
      </div>
    );
  }

  if (isServerError) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`flex items-start gap-2 border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-rose-700 dark:text-rose-300 ${className}`}
      >
        <ServerCrash size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <p className="font-['Noto_Sans_Bengali'] text-xs leading-5 text-text-primary">
          <span className="font-bold">{t('offline.serverErrorTitle')}</span>
          {' — '}
          {t('offline.serverErrorBody')}
        </p>
      </div>
    );
  }

  return null;
};

export default OfflineBanner;
