import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setOfflineContentStore } from './store';
import {
  resumeOrStartOfflineAttempt,
  saveOfflineAnswer,
  submitOfflineAttemptLocally,
  syncPendingOfflineAttempts,
} from './offlineAttempt';
import {
  buildOfflineResult,
  loadDownloadedPaper,
  openDownloadedExam,
  toOfflineExamPaper,
} from './offlineExamSource';
import type {
  OfflineAttemptRecord,
  OfflineContentKind,
  OfflinePaperRecord,
  UnitDownloadRecord,
} from './types';

/**
 * A downloaded paper, with every network call blocked.
 *
 * This is the whole offline exam as the student meets it — the intro's title
 * and duration, the start, answering, submit, the review — using only what is
 * on the device. Nothing here may reach the network, and the attempt that
 * results must sync exactly once, on its device-generated id.
 */

/** In-memory stand-in for the SQLite/IndexedDB store. */
class MemoryStore {
  papers: OfflinePaperRecord[] = [];
  attempts: OfflineAttemptRecord[] = [];
  downloads: UnitDownloadRecord[] = [];

  async init() {}

  async listDownloads(userId: string) {
    return this.downloads.filter((item) => item.userId === userId);
  }

  async getDownload(userId: string, unitId: string, kind: OfflineContentKind) {
    return (
      this.downloads.find(
        (item) => item.userId === userId && item.unitId === unitId && item.kind === kind
      ) ?? null
    );
  }

  async putUnitDownload(record: UnitDownloadRecord, papers: OfflinePaperRecord[]) {
    this.downloads.push(record);
    this.papers.push(...papers);
  }

  async listPapers(unitId: string, kind: OfflineContentKind) {
    return this.papers.filter((paper) => paper.unitId === unitId && paper.kind === kind);
  }

  async getPaper(paperId: string) {
    return this.papers.find((paper) => paper.paperId === paperId) ?? null;
  }

  async deleteUnit(unitId: string, kind: OfflineContentKind) {
    this.papers = this.papers.filter(
      (paper) => !(paper.unitId === unitId && paper.kind === kind)
    );
  }

  async putAttempt(attempt: OfflineAttemptRecord) {
    this.attempts = this.attempts.filter((item) => item.attemptId !== attempt.attemptId);
    this.attempts.push(attempt);
  }

  async getAttempt(attemptId: string) {
    return this.attempts.find((item) => item.attemptId === attemptId) ?? null;
  }

  async listAttempts(userId: string) {
    return this.attempts.filter((item) => item.userId === userId);
  }

  async deleteAttempt(attemptId: string) {
    this.attempts = this.attempts.filter((item) => item.attemptId !== attemptId);
  }
}

const downloadedPaper: OfflinePaperRecord = {
  paperId: 'jnu-a-2024-25-shift-3',
  unitId: 'jnu-a',
  kind: 'papers',
  revision: 'r1',
  downloadedAt: '2026-12-30T00:00:00.000Z',
  payload: {
    schemaVersion: 1,
    generatedAt: '2026-12-30T00:00:00.000Z',
    paper: {
      id: 'jnu-a-2024-25-shift-3',
      title: 'জগন্নাথ বিশ্ববিদ্যালয় ক ইউনিট ২০২৪-২৫ (৩য় শিফট)',
      titleEn: 'JnU A Unit 2024-25 (3rd shift)',
      durationMin: 20,
      totalMarks: 2,
      negativeMarks: 0.25,
    },
    questions: [
      {
        id: 'q1',
        body: { text_bn: 'প্রশ্ন এক', text_en: 'Question one' },
        options: [
          { id: '1', text_bn: 'ক', text_en: 'A' },
          { id: '2', text_bn: 'খ', text_en: 'B' },
        ],
        marks: 1,
      },
      {
        id: 'q2',
        body: { text_bn: 'প্রশ্ন দুই' },
        options: [
          { id: '1', text_bn: 'ক' },
          { id: '2', text_bn: 'খ' },
        ],
        marks: 1,
      },
    ],
    answers: [
      { id: 'q1', correct_option_ids: ['2'] },
      { id: 'q2', correct_option_ids: ['1'] },
    ],
  },
} as unknown as OfflinePaperRecord;

const blockNetwork = (): { calls: () => number } => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error('NETWORK_BLOCKED');
  }) as typeof globalThis.fetch;
  return {
    calls: () => {
      globalThis.fetch = original;
      return calls;
    },
  };
};

test('a downloaded paper goes from intro to result with no network', async () => {
  const store = new MemoryStore();
  store.papers.push(downloadedPaper);
  setOfflineContentStore(store);
  const network = blockNetwork();

  try {
    // 1. Intro: the header's title and duration come from the paper itself.
    const paper = await loadDownloadedPaper('jnu-a-2024-25-shift-3');
    assert.ok(paper);
    const meta = toOfflineExamPaper(paper);
    assert.equal(meta.title, 'জগন্নাথ বিশ্ববিদ্যালয় ক ইউনিট ২০২৪-২৫ (৩য় শিফট)');
    assert.equal(meta.duration_min, 20);

    // 2. Start: a local attempt with a device-generated id and a deadline.
    const started = await openDownloadedExam('user-1', 'jnu-a-2024-25-shift-3');
    assert.ok(started);
    assert.equal(started.questions.length, 2);
    assert.equal(started.attempt.status, 'in_progress');
    assert.match(
      started.attempt.attemptId,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    assert.equal(started.attempt.answers && Object.keys(started.attempt.answers).length, 0);
    assert.ok((started.attempt.deadlineAt ?? 0) > Date.now());

    // Leaving and coming back is the same attempt — it can only sync once.
    const reopened = await resumeOrStartOfflineAttempt(
      'user-1',
      paper
    );
    assert.equal(reopened.attemptId, started.attempt.attemptId);

    // 3. Answering is stored the moment it is tapped.
    await saveOfflineAnswer(started.attempt.attemptId, 'q1', '2');
    const answered = await store.getAttempt(started.attempt.attemptId);
    assert.deepEqual(answered?.answers, { q1: '2' });

    // 4. Submit: the attempt is closed and graded on the device.
    const submitted = await submitOfflineAttemptLocally(started.attempt.attemptId);
    assert.equal(submitted?.status, 'submitted');
    assert.equal(submitted?.score, 1);
    assert.equal(submitted?.total, 2);

    // 5. Result and review: the same payload shape the server result has.
    const result = await buildOfflineResult(started.attempt.attemptId);
    assert.ok(result);
    assert.equal(result.id, started.attempt.attemptId);
    assert.equal(result.score, 1);
    assert.equal(result.total_marks, 2);
    assert.equal(result.correct_count, 1);
    assert.equal(result.wrong_count, 0);
    assert.equal(result.skipped_count, 1);
    assert.equal(result.details_json?.questions?.length, 2);
    assert.equal(result.details_json?.details?.[0]?.status, 'correct');
    assert.equal(result.details_json?.details?.[1]?.status, 'skipped');
    assert.deepEqual(result.details_json?.userAnswers, { q1: '2' });

    // 6. Sync: one post, on the attempt's own id, and the record is gone.
    const posted: string[] = [];
    const outcomes = await syncPendingOfflineAttempts('user-1', async (attempt) => {
      posted.push(attempt.attemptId);
    });
    assert.deepEqual(
      outcomes.map((outcome) => outcome.synced),
      [true]
    );
    assert.deepEqual(posted, [started.attempt.attemptId]);

    // Running again (the reconnect handler fires more than once) posts nothing.
    const again = await syncPendingOfflineAttempts('user-1', async (attempt) => {
      posted.push(attempt.attemptId);
    });
    assert.equal(again.length, 0);
    assert.equal(posted.length, 1);

    // A synced attempt needs no local result any more: the server has it.
    assert.equal(await buildOfflineResult(started.attempt.attemptId), null);

    assert.equal(network.calls(), 0, 'no request may be made for a downloaded paper');
  } finally {
    setOfflineContentStore(null);
  }
});

test('a failed sync keeps the attempt for the next run', async () => {
  const store = new MemoryStore();
  store.papers.push(downloadedPaper);
  setOfflineContentStore(store);

  const started = await openDownloadedExam('user-1', 'jnu-a-2024-25-shift-3');
  await saveOfflineAnswer(started!.attempt.attemptId, 'q1', '2');
  await submitOfflineAttemptLocally(started!.attempt.attemptId);

  const outcomes = await syncPendingOfflineAttempts('user-1', async () => {
    throw new Error('NO_ROUTE');
  });
  assert.equal(outcomes[0].synced, false);

  const kept = await store.getAttempt(started!.attempt.attemptId);
  assert.equal(kept?.status, 'submitted');
  assert.equal(kept?.syncAttempts, 1);

  setOfflineContentStore(null);
});
