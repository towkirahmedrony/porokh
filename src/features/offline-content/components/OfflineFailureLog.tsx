import React, { useCallback, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { buildOfflineLog } from '../offlineLog';

export interface OfflineFailureLogProps {
  /** What failed: `fetch`, `validate`, `storage`, `open`… */
  step: string;
  paperId?: string | null;
  /** The real error, shown as it happened. */
  error: unknown;
  testId?: string;
}

/**
 * The real reason a downloaded paper could not be opened or saved.
 *
 * A device report is worth nothing without the build, the paper and the step, so
 * the same four lines can be copied with one tap instead of being retyped from
 * a screenshot.
 */
const OfflineFailureLog: React.FC<OfflineFailureLogProps> = ({
  step,
  paperId,
  error,
  testId,
}) => {
  const { t, language } = useLanguage();
  const [copied, setCopied] = useState(false);
  const log = buildOfflineLog({ step, paperId, error });
  const detail = log.split('\n').slice(4).join(' ').replace(/^error: /, '');

  const copy = useCallback(async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(log);
      } else {
        const area = document.createElement('textarea');
        area.value = log;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // A refused clipboard leaves the text on screen to be read out instead.
    }
  }, [log]);

  return (
    <div className="mt-2" role="alert">
      <p
        data-testid={testId ? `${testId}-detail` : 'offline-failure-detail'}
        className="break-words font-mono text-[10px] leading-snug text-red-600/80"
      >
        {step}
        {' · '}
        {paperId ?? '-'}
        {detail ? ` · ${detail}` : ''}
      </p>
      <button
        type="button"
        onClick={() => void copy()}
        className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-card-border px-2.5 py-1.5 text-[11px] font-semibold text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        {copied ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {copied
          ? language === 'bn'
            ? 'কপি হয়েছে'
            : 'Copied'
          : t('offline.copyLog')}
      </button>
    </div>
  );
};

export default OfflineFailureLog;
