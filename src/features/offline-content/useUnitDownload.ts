import { useCallback, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { useNetworkStatus } from '@/shared/hooks/useNetworkStatus';
import { getOfflineContentStore } from './store';
import {
  OfflineDownloadError,
  deleteUnitDownload,
  downloadUnit,
  isUpdateAvailable,
  selectDownloadablePapers,
  type DownloadablePaper,
  type DownloadFailure,
} from './unitDownload';
import type {
  OfflineContentKind,
  UnitDownloadProgress,
  UnitDownloadRecord,
} from './types';

export interface UseUnitDownloadInput {
  unitId: string;
  /** 'papers' for the past-question tab, 'models' for the model-test tab. */
  kind: OfflineContentKind;
  unitName: string;
  universityName: string;
  papers: DownloadablePaper[];
}

export interface UseUnitDownloadResult {
  /** The download UI only exists in the native app. */
  available: boolean;
  record: UnitDownloadRecord | null;
  progress: UnitDownloadProgress | null;
  busy: boolean;
  error: string | null;
  /** TEMPORARY diagnostics: step, paper id and the real error message. */
  failure: DownloadFailure | null;
  updateAvailable: boolean;
  downloadableCount: number;
  download: () => Promise<void>;
  update: () => Promise<void>;
  remove: () => Promise<void>;
  refresh: () => Promise<void>;
}

/**
 * State and actions for one admission unit's offline copy.
 *
 * Reading the record happens on mount and after every action; the manifest
 * check is best-effort so the panel still works with no connection.
 */
export function useUnitDownload(input: UseUnitDownloadInput): UseUnitDownloadResult {
  const { user } = useAuth();
  const { isOffline } = useNetworkStatus();
  const [record, setRecord] = useState<UnitDownloadRecord | null>(null);
  const [progress, setProgress] = useState<UnitDownloadProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<DownloadFailure | null>(null);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  const available = Capacitor.isNativePlatform();
  const userId = user?.id ?? '';

  const downloadableCount = useMemo(
    () => selectDownloadablePapers(input.papers).length,
    [input.papers]
  );

  const refresh = useCallback(async () => {
    if (!available || !userId || !input.unitId) return;
    try {
      const store = await getOfflineContentStore();
      const found = await store.getDownload(userId, input.unitId, input.kind);
      setRecord(found);
      setUpdateAvailable(found ? await isUpdateAvailable(found).catch(() => false) : false);
    } catch (error) {
      console.error('[offline-download] reading the download record failed', error);
      setRecord(null);
    }
  }, [available, userId, input.unitId, input.kind]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = useCallback(
    async (mode: 'download' | 'update') => {
      if (!available || !userId) return;
      if (isOffline) {
        setError('offline');
        return;
      }

      setBusy(true);
      setError(null);
      setFailure(null);
      setProgress({ phase: 'manifest', done: 0, total: 1, ratio: 0 });

      try {
        await downloadUnit({
          unitId: input.unitId,
          kind: input.kind,
          unitName: input.unitName,
          universityName: input.universityName,
          userId,
          papers: input.papers,
          onProgress: setProgress,
        });
        await refresh();
      } catch (caught) {
        const message = caught instanceof Error ? caught.message : 'DOWNLOAD_FAILED';
        // The reason is kept in the console so a failure can be read off the
        // device; the button shows the one plain sentence for it.
        console.error('[offline-download] download failed:', message, caught);
        setError(message === 'NO_DOWNLOADABLE_PAPERS' ? 'no_papers' : 'failed');
        if (caught instanceof OfflineDownloadError) {
          setFailure({
            step: caught.step,
            code: caught.code,
            detail: caught.detail,
            paperId: caught.paperId,
          });
        } else {
          setFailure({
            step: 'fetch',
            code: message,
            detail: caught instanceof Error ? caught.stack ?? '' : String(caught),
          });
        }
      } finally {
        setBusy(false);
        setProgress(null);
        void mode;
      }
    },
    [
      available,
      userId,
      isOffline,
      input.unitId,
      input.kind,
      input.unitName,
      input.universityName,
      input.papers,
      refresh,
    ]
  );

  const download = useCallback(() => run('download'), [run]);
  const update = useCallback(() => run('update'), [run]);

  const remove = useCallback(async () => {
    setBusy(true);
    setError(null);
    setFailure(null);
    try {
      await deleteUnitDownload(input.unitId, input.kind);
      await refresh();
    } catch (error) {
      console.error('[offline-download] deleting the download failed', error);
      setError('failed');
    } finally {
      setBusy(false);
    }
  }, [input.unitId, input.kind, refresh]);

  return {
    available,
    record,
    progress,
    busy,
    error,
    failure,
    updateAvailable,
    downloadableCount,
    download,
    update,
    remove,
    refresh,
  };
}
