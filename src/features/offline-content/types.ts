/**
 * Offline content: a whole admission unit (its free, published papers) kept on
 * the device so the app works without connectivity.
 *
 * Only the static public payload from Phase 2 is stored — the same JSON the
 * question bank reads from the Worker — so a downloaded paper cannot contain
 * more than a student with a connection would see.
 */

import type { ContentPaperPayload } from '@/features/question-bank/services/r2ContentService';

/**
 * Which list of a unit a download belongs to.
 *
 * The two tabs of one unit (past questions and model tests) are downloaded
 * separately: 640 model-test questions and 12 past papers are different things
 * to keep on a phone, and one must never overwrite the other.
 */
export type OfflineContentKind = 'papers' | 'models';

export interface UnitDownloadRecord {
  unitId: string;
  kind: OfflineContentKind;
  userId: string;
  unitName: string;
  universityName: string;
  /** Manifest version the unit was downloaded at; a newer one means "update". */
  manifestVersion: string;
  downloadedAt: string;
  paperCount: number;
  questionCount: number;
}

export interface OfflinePaperRecord {
  paperId: string;
  unitId: string;
  kind: OfflineContentKind;
  revision: string;
  downloadedAt: string;
  payload: ContentPaperPayload;
}

export type OfflineAttemptStatus = 'in_progress' | 'submitted' | 'synced';

/** One local attempt at one downloaded paper. `attemptId` is generated on the device. */
export interface OfflineAttemptRecord {
  attemptId: string;
  userId: string;
  paperId: string;
  unitId: string;
  status: OfflineAttemptStatus;
  startedAt: number;
  deadlineAt: number | null;
  submittedAt: number | null;
  /** Selected option per question, by question id. */
  answers: Record<string, string>;
  score: number | null;
  total: number | null;
  /** Epoch ms of the last sync attempt, and the last error if it failed. */
  lastSyncAt: number | null;
  lastSyncError: string | null;
  syncAttempts: number;
}

export interface UnitDownloadProgress {
  phase: 'manifest' | 'papers' | 'images' | 'saving' | 'done';
  done: number;
  total: number;
  /** 0..1 for a progress bar. */
  ratio: number;
}

export interface UnitDownloadState {
  downloaded: boolean;
  /** A newer manifest version exists for an already downloaded unit. */
  updateAvailable: boolean;
  record: UnitDownloadRecord | null;
  progress: UnitDownloadProgress | null;
  error: string | null;
}

export type { ContentPaperPayload };
