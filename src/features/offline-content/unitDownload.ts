import {
  fetchContentManifest,
  fetchContentPaper,
} from '@/features/question-bank/services/r2ContentService';
import { getOfflineContentStore } from './store';
import type {
  OfflinePaperRecord,
  UnitDownloadProgress,
  UnitDownloadRecord,
} from './types';

/**
 * Download one admission unit for offline use.
 *
 * Eligibility is decided twice: the Worker only publishes free, published,
 * non-live papers (Phase 2), and this filter repeats the rule on the client so
 * a premium or scheduled paper can never be stored from a stale manifest.
 * Premium access is therefore whatever the student sees while online — nothing
 * is unlocked by downloading.
 */

export interface DownloadablePaper {
  id: string;
  title: string;
  isPremium?: boolean | null;
  startTime?: string | null;
  endTime?: string | null;
  questionCount?: number | null;
}

/**
 * A paper may be downloaded when it is free and outside any live window.
 * A missing window means "always open", the same rule the server uses.
 */
export const isPaperDownloadable = (
  paper: DownloadablePaper,
  nowMs: number = Date.now()
): boolean => {
  if (paper?.isPremium === true) return false;

  const start = paper.startTime ? Date.parse(paper.startTime) : Number.NaN;
  const end = paper.endTime ? Date.parse(paper.endTime) : Number.NaN;

  if (Number.isFinite(end) && nowMs < end) return false; // live or scheduled
  if (Number.isFinite(start) && nowMs < start) return false;
  return true;
};

export const selectDownloadablePapers = (
  papers: DownloadablePaper[],
  nowMs: number = Date.now()
): DownloadablePaper[] => papers.filter((paper) => isPaperDownloadable(paper, nowMs));

export interface DownloadUnitInput {
  unitId: string;
  unitName: string;
  universityName: string;
  userId: string;
  papers: DownloadablePaper[];
  onProgress?: (progress: UnitDownloadProgress) => void;
  nowMs?: number;
}

export interface DownloadUnitResult {
  record: UnitDownloadRecord;
  downloaded: number;
  skipped: number;
}

export class OfflineDownloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineDownloadError';
  }
}

/**
 * Fetches every eligible paper of a unit from the static content cache and
 * stores it. `manifestVersion` is kept so the UI can tell "already downloaded"
 * from "a newer version is available".
 */
export const downloadUnit = async (
  input: DownloadUnitInput
): Promise<DownloadUnitResult> => {
  const nowMs = input.nowMs ?? Date.now();
  const eligible = selectDownloadablePapers(input.papers, nowMs);

  if (eligible.length === 0) {
    throw new OfflineDownloadError('NO_DOWNLOADABLE_PAPERS');
  }

  input.onProgress?.({ phase: 'manifest', done: 0, total: 1, ratio: 0 });

  const manifest = await fetchContentManifest();
  if (!manifest) {
    throw new OfflineDownloadError('CONTENT_CACHE_UNAVAILABLE');
  }

  const papers: OfflinePaperRecord[] = [];
  let skipped = 0;

  for (let index = 0; index < eligible.length; index += 1) {
    const paper = eligible[index];
    input.onProgress?.({
      phase: 'papers',
      done: index,
      total: eligible.length,
      ratio: eligible.length ? index / eligible.length : 0,
    });

    const payload = await fetchContentPaper(paper.id);
    if (!payload || !payload.questions?.length) {
      skipped += 1;
      continue;
    }

    papers.push({
      paperId: paper.id,
      unitId: input.unitId,
      revision: manifest.papers?.[paper.id]?.revision ?? payload.revision ?? '',
      downloadedAt: new Date(nowMs).toISOString(),
      payload,
    });
  }

  if (papers.length === 0) {
    throw new OfflineDownloadError('NOTHING_DOWNLOADED');
  }

  input.onProgress?.({ phase: 'saving', done: 0, total: 1, ratio: 0.95 });

  const questionCount = papers.reduce(
    (sum, paper) => sum + (paper.payload.questions?.length ?? 0),
    0
  );

  const record: UnitDownloadRecord = {
    unitId: input.unitId,
    userId: input.userId,
    unitName: input.unitName,
    universityName: input.universityName,
    manifestVersion: manifest.version,
    downloadedAt: new Date(nowMs).toISOString(),
    paperCount: papers.length,
    questionCount,
  };

  const store = await getOfflineContentStore();
  await store.putUnitDownload(record, papers);

  input.onProgress?.({ phase: 'done', done: 1, total: 1, ratio: 1 });

  return { record, downloaded: papers.length, skipped };
};

export const deleteUnitDownload = async (unitId: string): Promise<void> => {
  const store = await getOfflineContentStore();
  await store.deleteUnit(unitId);
};

/** True when the manifest moved on since this unit was downloaded. */
export const isUpdateAvailable = async (record: UnitDownloadRecord): Promise<boolean> => {
  const manifest = await fetchContentManifest();
  if (!manifest?.version) return false;
  return manifest.version !== record.manifestVersion;
};
