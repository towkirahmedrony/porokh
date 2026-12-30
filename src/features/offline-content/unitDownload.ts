import { fetchContentManifest } from '@/features/question-bank/services/r2ContentService';
import { getOfflineContentStore } from './store';
import { fetchPaperPayload, findIncompleteQuestion } from './paperContent';
import { inlinePaperImages } from './offlineImages';
import type {
  OfflineContentKind,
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
  titleEn?: string | null;
  examYearLabel?: string | null;
  examSession?: string | null;
  isPremium?: boolean | null;
  startTime?: string | null;
  endTime?: string | null;
  questionCount?: number | null;
  durationMin?: number | null;
  totalMarks?: number | null;
  negativeMarks?: number | null;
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
  /** Past questions and model tests are downloaded and kept separately. */
  kind: OfflineContentKind;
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
 * Fetches every eligible paper of a unit and stores it.
 *
 * Each paper comes from the static content cache when it has it and from the
 * reader's own reads when it does not — a cache that is empty or unreachable
 * must not turn into "the download failed". The unit is only stored when every
 * eligible paper arrived: half a unit is not a download, and marking it as one
 * would hide the papers that are missing. `manifestVersion` is kept so the UI
 * can tell "already downloaded" from "a newer version is available".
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

  // The manifest is an optimisation, not a requirement: the content cache can
  // be empty (or its URL unset) and the papers still come from the same reads
  // the question bank uses online. A download that needs the cache is a
  // download that fails for every paper at once.
  const manifest = await fetchContentManifest();

  const papers: OfflinePaperRecord[] = [];
  const failures: string[] = [];

  for (let index = 0; index < eligible.length; index += 1) {
    const paper = eligible[index];
    input.onProgress?.({
      phase: 'papers',
      done: index,
      total: eligible.length,
      ratio: eligible.length ? index / eligible.length : 0,
    });

    try {
      const payload = await fetchPaperPayload({
        id: paper.id,
        title: paper.title,
        titleEn: paper.titleEn ?? null,
        examYearLabel: paper.examYearLabel ?? null,
        examSession: paper.examSession ?? null,
        durationMin: paper.durationMin ?? null,
        totalMarks: paper.totalMarks ?? null,
        negativeMarks: paper.negativeMarks ?? null,
        questionCount: paper.questionCount ?? null,
      });

      if (!payload || !payload.questions?.length) {
        failures.push(`${paper.id}:no-questions`);
        continue;
      }

      // A paper that would show an empty question (premium-redacted row, or a
      // stimulus the payload cannot carry) is not a complete download.
      const incomplete = findIncompleteQuestion(payload);
      if (incomplete) {
        console.warn(`[offline-download] ${paper.id}: ${incomplete}`);
        failures.push(`${paper.id}:${incomplete.toLowerCase()}`);
        continue;
      }

      const withImages = await inlinePaperImages(payload);
      if (withImages.missed > 0) {
        console.warn(
          `[offline-download] ${paper.id}: ${withImages.missed} image(s) stayed remote`
        );
      }

      papers.push({
        paperId: paper.id,
        unitId: input.unitId,
        kind: input.kind,
        revision: manifest?.papers?.[paper.id]?.revision ?? payload.revision ?? '',
        downloadedAt: new Date(nowMs).toISOString(),
        payload: withImages.payload,
      });
    } catch (error) {
      console.error(`[offline-download] paper ${paper.id} failed`, error);
      failures.push(`${paper.id}:read-failed`);
    }
  }

  // A partial download is not a download: storing half a unit would mark it as
  // "downloaded" and the missing papers would never be fetched again.
  if (failures.length > 0) {
    throw new OfflineDownloadError(`INCOMPLETE_DOWNLOAD:${failures.join(',')}`);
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
    kind: input.kind,
    userId: input.userId,
    unitName: input.unitName,
    universityName: input.universityName,
    manifestVersion: manifest?.version ?? '',
    downloadedAt: new Date(nowMs).toISOString(),
    paperCount: papers.length,
    questionCount,
  };

  const store = await getOfflineContentStore();
  await store.putUnitDownload(record, papers);

  input.onProgress?.({ phase: 'done', done: 1, total: 1, ratio: 1 });

  return { record, downloaded: papers.length, skipped: 0 };
};

export const deleteUnitDownload = async (
  unitId: string,
  kind: OfflineContentKind
): Promise<void> => {
  const store = await getOfflineContentStore();
  await store.deleteUnit(unitId, kind);
};

/** True when the manifest moved on since this unit was downloaded. */
export const isUpdateAvailable = async (record: UnitDownloadRecord): Promise<boolean> => {
  const manifest = await fetchContentManifest();
  // An unknown version on either side is not an update: a download that could
  // not read the manifest must not offer an update it cannot verify.
  if (!manifest?.version || !record.manifestVersion) return false;
  return manifest.version !== record.manifestVersion;
};
