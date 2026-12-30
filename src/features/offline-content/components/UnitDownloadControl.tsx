import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, CheckCircle2, RefreshCw, Trash2, Loader2 } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { useUnitDownload } from '../useUnitDownload';
import { useOfflineSync } from '../useOfflineSync';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { getOfflineContentStore } from '../store';
import type { DownloadablePaper } from '../unitDownload';
import type { OfflineContentKind } from '../types';

export interface UnitDownloadControlProps {
  unitId: string;
  unitName: string;
  universityName: string;
  papers: DownloadablePaper[];
  /** Which tab of the unit this card downloads. */
  kind: OfflineContentKind;
}

/**
 * "Save offline" for one admission unit.
 *
 * Rendered only inside the native app — `useUnitDownload().available` is false
 * on the website, so the download UI never exists there. The button is the
 * whole offline feature surface: download, progress, status, update, delete.
 */
const UnitDownloadControl: React.FC<UnitDownloadControlProps> = ({
  unitId,
  unitName,
  universityName,
  papers,
  kind,
}) => {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const bn = language === 'bn';
  const navigate = useNavigate();
  const download = useUnitDownload({ unitId, kind, unitName, universityName, papers });
  const [confirming, setConfirming] = useState(false);
  const [offlinePapers, setOfflinePapers] = useState<Array<{ id: string; title: string }>>([]);

  // Downloaded papers are the entry point to the offline exam runner.
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!download.record) {
        setOfflinePapers([]);
        return;
      }
      try {
        const store = await getOfflineContentStore();
        const list = await store.listPapers(unitId, kind);
        if (cancelled) return;
        setOfflinePapers(
          list.map((paper) => ({
            id: paper.paperId,
            title: bn
              ? paper.payload.paper?.title || paper.paperId
              : paper.payload.paper?.titleEn || paper.payload.paper?.title || paper.paperId,
          }))
        );
      } catch {
        if (!cancelled) setOfflinePapers([]);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [download.record, unitId, kind, bn]);

  // Any queued offline attempt is pushed as soon as the device is online.
  useOfflineSync(user?.id ?? null);

  if (!download.available) return null;

  const record = download.record;
  const percent = download.progress ? Math.round(download.progress.ratio * 100) : 0;

  return (
    <section
      className="mt-3 rounded-2xl border border-card-border bg-card-bg p-3"
      data-testid="unit-download-control"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 font-['Noto_Sans_Bengali'] text-[13px] font-bold text-text-primary">
            <Download className="h-4 w-4 text-primary" aria-hidden="true" />
            {record ? t('offline.downloaded') : t('offline.download')}
          </p>
          <p className="mt-0.5 font-['Noto_Sans_Bengali'] text-[11px] leading-[1.6] text-text-secondary">
            {record
              ? `${t('offline.paperCount', { count: String(record.paperCount) })} · ${t('offline.questionCount', { count: String(record.questionCount) })}`
              : t('offline.hint')}
          </p>
        </div>

        {!record && !download.busy ? (
          <button
            type="button"
            onClick={() => void download.download()}
            disabled={download.downloadableCount === 0}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-[12px] font-semibold text-white transition-opacity disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {t('offline.download')}
          </button>
        ) : null}
      </div>

      {download.busy && download.progress ? (
        <div className="mt-3" role="status" aria-live="polite">
          <div className="flex items-center justify-between text-[11px] text-text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              {t('offline.downloading')}
            </span>
            <span>{percent}%</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      ) : null}

      {record && !download.busy ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg bg-surface-elevated px-2 py-1 text-[11px] font-semibold text-text-secondary">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
            {t('offline.downloaded')}
          </span>

          {download.updateAvailable ? (
            <button
              type="button"
              onClick={() => void download.update()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-card-border px-2.5 py-1.5 text-[11px] font-semibold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('offline.update')}
            </button>
          ) : null}

          {confirming ? (
            <span className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                  void download.remove();
                }}
                className="rounded-lg bg-red-500 px-2.5 py-1.5 text-[11px] font-semibold text-white"
              >
                {t('offline.delete')}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded-lg border border-card-border px-2.5 py-1.5 text-[11px] font-semibold text-text-secondary"
              >
                {bn ? 'না' : 'No'}
              </button>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              aria-label={t('offline.deleteConfirm')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-card-border px-2.5 py-1.5 text-[11px] font-semibold text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {t('offline.delete')}
            </button>
          )}
        </div>
      ) : null}

      {offlinePapers.length > 0 ? (
        <div className="mt-3 space-y-1.5">
          {offlinePapers.map((paper) => (
            <button
              key={paper.id}
              type="button"
              onClick={() => navigate(`/offline/exam/${encodeURIComponent(paper.id)}`)}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-card-border px-3 py-2 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <span className="min-w-0 flex-1 truncate font-['Noto_Sans_Bengali'] text-[12px] font-semibold text-text-primary">
                {paper.title}
              </span>
              <span className="shrink-0 text-[11px] font-semibold text-primary">
                {bn ? 'শুরু করো' : 'Start'}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      {download.error ? (
        <div className="mt-2" role="alert">
          <p className="font-['Noto_Sans_Bengali'] text-[11px] text-red-500">
            {download.error === 'no_papers'
              ? t('offline.noPapers')
              : download.error === 'offline'
                ? t('offline.offlineNow')
                : t('offline.failed')}
          </p>
          {/* TEMPORARY: the real step, paper and message, for device QA. */}
          {download.failure ? (
            <p
              data-testid="download-failure-detail"
              className="mt-1 break-words font-mono text-[10px] leading-snug text-red-600/80"
            >
              {download.failure.step}
              {' · '}
              {download.failure.paperId ?? '-'}
              {' · '}
              {download.failure.code}
              {download.failure.detail ? `: ${download.failure.detail}` : ''}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
};

export default UnitDownloadControl;
