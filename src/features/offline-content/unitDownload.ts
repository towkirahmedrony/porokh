import {
  fetchContentManifest,
  type ContentPaperPayload,
} from '@/features/question-bank/services/r2ContentService';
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
  /** Test seam: replaces the per-paper payload read. */
  loadPaper?: (paper: DownloadablePaper) => Promise<ContentPaperPayload | null>;
}

export interface DownloadUnitResult {
  record: UnitDownloadRecord;
  downloaded: number;
  skipped: number;
}

/** Papers fetched in parallel. Pages of one paper are always sequential. */
export const MAX_CONCURRENT_PAPERS = 2;

/** Runs `work` over `items` with at most `limit` in flight, preserving order. */
export const runWithConcurrency = async <T>(
  items: T[],
  limit: number,
  work: (item: T) => Promise<void>
): Promise<void> => {
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      await work(items[index]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker())
  );
};

/** The part of the download that failed. */
export type DownloadStep = 'fetch' | 'validate' | 'images' | 'storage';

/** What the UI prints under the failed sentence so a device can be diagnosed. */
export interface DownloadFailure {
  step: DownloadStep;
  code: string;
  detail: string;
  paperId?: string;
}

export class OfflineDownloadError extends Error {
  readonly step: DownloadStep;
  readonly code: string;
  readonly detail: string;
  readonly paperId?: string;

  constructor(failure: DownloadFailure) {
    super(failure.code);
    this.name = 'OfflineDownloadError';
    this.step = failure.step;
    this.code = failure.code;
    this.detail = failure.detail;
    this.paperId = failure.paperId;
  }
}

const describeError = (error: unknown): string => {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  try {
    return typeof error === 'string' ? error : JSON.stringify(error);
  } catch {
    return String(error);
  }
};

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
    throw new OfflineDownloadError({
      step: 'validate',
      code: 'NO_DOWNLOADABLE_PAPERS',
      detail: `${input.papers.length} paper(s) offered, none free and finished`,
    });
  }

  input.onProgress?.({ phase: 'manifest', done: 0, total: 1, ratio: 0 });

  // The manifest is an optimisation, not a requirement: the content cache can
  // be empty (or its URL unset) and the papers still come from the same reads
  // the question bank uses online. A download that needs the cache is a
  // download that fails for every paper at once.
  const manifest = await fetchContentManifest();

  const papers: OfflinePaperRecord[] = [];
  const failures: string[] = [];
  // The first failure is the one the UI prints: step, paper and the real
  // message. Every later one is kept in the list so the log shows the extent.
  let firstFailure: DownloadFailure | null = null;
  const fail = (failure: DownloadFailure) => {
    failures.push(`${failure.paperId ?? '-'}:${failure.code}`);
    if (!firstFailure) firstFailure = failure;
    console.error('[offline-download] failure', failure);
  };

  const loadPaper = input.loadPaper ??
    ((paper: DownloadablePaper) =>
      fetchPaperPayload({
        id: paper.id,
        title: paper.title,
        titleEn: paper.titleEn ?? null,
        examYearLabel: paper.examYearLabel ?? null,
        examSession: paper.examSession ?? null,
        durationMin: paper.durationMin ?? null,
        totalMarks: paper.totalMarks ?? null,
        negativeMarks: paper.negativeMarks ?? null,
        questionCount: paper.questionCount ?? null,
      }));

  let finished = 0;
  const processPaper = async (paper: DownloadablePaper): Promise<void> => {
    const report = () => {
      finished += 1;
      input.onProgress?.({
        phase: 'papers',
        done: finished,
        total: eligible.length,
        ratio: eligible.length ? finished / eligible.length : 0,
      });
    };

    let payload: ContentPaperPayload | null = null;
    try {
      payload = await loadPaper(paper);
    } catch (error) {
      fail({ step: 'fetch', code: 'FETCH_FAILED', detail: describeError(error), paperId: paper.id });
      report();
      return;
    }

    if (!payload || !payload.questions?.length) {
      fail({
        step: 'fetch',
        code: payload ? 'NO_QUESTIONS' : 'NO_PAYLOAD',
        detail: payload ? 'payload has no questions' : 'no payload from cache or reader',
        paperId: paper.id,
      });
      report();
      return;
    }

    // A paper that would show an empty question (premium-redacted row, or a
    // stimulus the payload cannot carry) is not a complete download.
    const incomplete = findIncompleteQuestion(payload);
    if (incomplete) {
      fail({ step: 'validate', code: incomplete, detail: 'question without usable content', paperId: paper.id });
      report();
      return;
    }

    const expected = paper.questionCount ?? null;
    if (expected !== null && expected > 0 && payload.questions.length !== expected) {
      fail({
        step: 'validate',
        code: 'QUESTION_COUNT_MISMATCH',
        detail: `fetched ${payload.questions.length}, card says ${expected}`,
        paperId: paper.id,
      });
      report();
      return;
    }

    let withImages = { payload, cached: 0, missed: 0 };
    try {
      withImages = await inlinePaperImages(payload);
    } catch (error) {
      fail({ step: 'images', code: 'IMAGE_INLINE_FAILED', detail: describeError(error), paperId: paper.id });
      report();
      return;
    }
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
    report();
  };

  // Two papers at a time: one more warms nothing and doubles the load on the
  // database that is already close to its statement timeout.
  await runWithConcurrency(eligible, MAX_CONCURRENT_PAPERS, processPaper);

  // A partial download is not a download: storing half a unit would mark it as
  // "downloaded" and the missing papers would never be fetched again.
  if (firstFailure) {
    throw new OfflineDownloadError(firstFailure);
  }

  if (papers.length === 0) {
    throw new OfflineDownloadError({
      step: 'fetch',
      code: 'NOTHING_DOWNLOADED',
      detail: 'no paper produced a payload',
    });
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
  try {
    await store.putUnitDownload(record, papers);
  } catch (error) {
    throw new OfflineDownloadError({
      step: 'storage',
      code: 'STORAGE_WRITE_FAILED',
      detail: describeError(error),
    });
  }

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
