import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_CONCURRENT_PAPERS,
  OfflineDownloadError,
  downloadUnit,
  type DownloadablePaper,
} from './unitDownload';
import { isStatementTimeout, retryOnTimeout } from './paperContent';
import { setOfflineContentStore, type OfflineContentStore } from './store';
import type {
  OfflineAttemptRecord,
  OfflinePaperRecord,
  UnitDownloadRecord,
} from './types';
import type { ContentPaperPayload } from '@/features/question-bank/services/r2ContentService';

/**
 * The JnU A-unit download that failed on device at ~90%: 10 papers, 885
 * questions. This drives `downloadUnit` with the same shape through the store
 * contract (what the SQLite and IndexedDB stores both implement), so a
 * regression in the pipeline — a paper dropped, a count that no longer adds
 * up, a kind overwriting the other — fails in CI instead of on a phone.
 */

/** The real per-paper question counts of the Jagannath A-unit past papers. */
const JNU_A_PAPERS: Array<[string, number]> = [
  ['jnu-a-2011-12', 104],
  ['jnu-a-2012-13', 69],
  ['jnu-a-2013-14', 102],
  ['jnu-a-2014-15', 108],
  ['jnu-a-2015-16', 107],
  ['jnu-a-2016-17', 101],
  ['jnu-a-2017-18', 103],
  ['jnu-a-2024-25-shift-1', 32],
  ['jnu-a-2024-25-shift-3', 31],
  ['jnu-a-2025-26', 128],
];

const TOTAL_QUESTIONS = 885;

const papers: DownloadablePaper[] = JNU_A_PAPERS.map(([id, count]) => ({
  id,
  title: `জবি এ ইউনিট ${id}`,
  questionCount: count,
}));

const payloadFor = (paper: DownloadablePaper): ContentPaperPayload => {
  const count = paper.questionCount ?? 0;
  const questions = Array.from({ length: count }, (_, index) => ({
    id: `${paper.id}-q${index + 1}`,
    sequence: index + 1,
    marks: 1,
    body: { text_bn: `প্রশ্ন ${index + 1}` },
    options: [
      { id: '1', text_bn: 'ক' },
      { id: '2', text_bn: 'খ' },
      { id: '3', text_bn: 'গ' },
      { id: '4', text_bn: 'ঘ' },
    ],
    explanation: null,
  }));

  return {
    schemaVersion: 1,
    generatedAt: '2026-12-30T00:00:00.000Z',
    revision: `rev-${paper.id}`,
    paper: { id: paper.id, title: paper.title, negativeMarks: 0.25, questionCount: count },
    questions,
    answers: questions.map((question) => ({
      id: question.id,
      correct_option_ids: ['2'],
    })),
  };
};

/** The store contract every real store implements, in memory. */
class MemoryStore implements OfflineContentStore {
  downloads: UnitDownloadRecord[] = [];
  papers: OfflinePaperRecord[] = [];
  attempts: OfflineAttemptRecord[] = [];
  failOnWrite: string | null = null;

  async init(): Promise<void> {}

  async listDownloads(userId: string): Promise<UnitDownloadRecord[]> {
    return this.downloads.filter((item) => item.userId === userId);
  }

  async getDownload(userId: string, unitId: string, kind: 'papers' | 'models') {
    return (
      this.downloads.find(
        (item) => item.userId === userId && item.unitId === unitId && item.kind === kind
      ) ?? null
    );
  }

  async putUnitDownload(record: UnitDownloadRecord, papers: OfflinePaperRecord[]) {
    if (this.failOnWrite) throw new Error(this.failOnWrite);
    this.downloads = this.downloads.filter(
      (item) => !(item.unitId === record.unitId && item.kind === record.kind)
    );
    this.downloads.push(record);
    this.papers = this.papers.filter(
      (paper) => !(paper.unitId === record.unitId && paper.kind === record.kind)
    );
    this.papers.push(...papers);
  }

  async listPapers(unitId: string, kind: 'papers' | 'models') {
    return this.papers.filter((paper) => paper.unitId === unitId && paper.kind === kind);
  }

  async getPaper(paperId: string) {
    return this.papers.find((paper) => paper.paperId === paperId) ?? null;
  }

  async deleteUnit(unitId: string, kind: 'papers' | 'models') {
    this.downloads = this.downloads.filter(
      (item) => !(item.unitId === unitId && item.kind === kind)
    );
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

const runDownload = async (
  store: MemoryStore,
  kind: 'papers' | 'models',
  overrides: { loadPaper?: (paper: DownloadablePaper) => Promise<ContentPaperPayload | null> } = {}
) => {
  setOfflineContentStore(store);
  return downloadUnit({
    unitId: 'jnu-a',
    kind,
    unitName: 'এ ইউনিট (বিজ্ঞান)',
    universityName: 'জগন্নাথ বিশ্ববিদ্যালয়',
    userId: 'user-1',
    papers,
    loadPaper: overrides.loadPaper ?? (async (paper) => payloadFor(paper)),
    nowMs: Date.parse('2026-12-30T00:00:00Z'),
  });
};

test('10 JnU A unit papers with 885 questions download and store completely', async () => {
  const store = new MemoryStore();
  const result = await runDownload(store, 'papers');

  assert.equal(result.downloaded, 10);
  assert.equal(result.record.paperCount, 10);
  assert.equal(result.record.questionCount, TOTAL_QUESTIONS);

  const stored = await store.listPapers('jnu-a', 'papers');
  assert.equal(stored.length, 10);
  assert.equal(
    stored.reduce((sum, paper) => sum + (paper.payload.questions?.length ?? 0), 0),
    TOTAL_QUESTIONS
  );

  // Every question keeps its answer key: an exam without keys cannot be graded.
  assert.equal(
    stored.reduce((sum, paper) => sum + (paper.payload.answers?.length ?? 0), 0),
    TOTAL_QUESTIONS
  );

  // The model-test tab of the same unit is untouched.
  assert.equal((await store.listPapers('jnu-a', 'models')).length, 0);
  assert.equal(await store.getDownload('user-1', 'jnu-a', 'models'), null);
  assert.ok(await store.getDownload('user-1', 'jnu-a', 'papers'));
});

test('a paper that fails validation aborts the whole unit and stores nothing', async () => {
  const store = new MemoryStore();
  const failing = 'jnu-a-2025-26'; // the last paper, where the device failed

  await assert.rejects(
    () =>
      runDownload(store, 'papers', {
        loadPaper: async (paper) => {
          const payload = payloadFor(paper);
          if (paper.id === failing) {
            payload.questions[0] = { ...payload.questions[0], body: {}, options: [] };
          }
          return payload;
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof OfflineDownloadError);
      assert.equal(error.step, 'validate');
      assert.equal(error.code, 'LOCKED_QUESTION');
      assert.equal(error.paperId, failing);
      return true;
    }
  );

  assert.equal(await store.getDownload('user-1', 'jnu-a', 'papers'), null);
  assert.equal((await store.listPapers('jnu-a', 'papers')).length, 0);
});

test('a question count that no longer matches the card is a validation failure', async () => {
  const store = new MemoryStore();

  await assert.rejects(
    () =>
      runDownload(store, 'papers', {
        loadPaper: async (paper) => {
          const payload = payloadFor(paper);
          if (paper.id === 'jnu-a-2011-12') payload.questions.pop();
          return payload;
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof OfflineDownloadError);
      assert.equal(error.code, 'QUESTION_COUNT_MISMATCH');
      assert.match(error.detail, /fetched 103, card says 104/);
      return true;
    }
  );

  assert.equal((await store.listPapers('jnu-a', 'papers')).length, 0);
});

test('a storage failure is reported as the storage step, not as a fetch failure', async () => {
  const store = new MemoryStore();
  store.failOnWrite = 'SQLITE_FULL: database or disk is full';

  await assert.rejects(
    () => runDownload(store, 'papers'),
    (error: unknown) => {
      assert.ok(error instanceof OfflineDownloadError);
      assert.equal(error.step, 'storage');
      assert.equal(error.code, 'STORAGE_WRITE_FAILED');
      assert.match(error.detail, /SQLITE_FULL/);
      return true;
    }
  );
});

test('papers are fetched at most two at a time', async () => {
  let inFlight = 0;
  let peak = 0;
  const store = new MemoryStore();

  await runDownload(store, 'papers', {
    loadPaper: async (paper) => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return payloadFor(paper);
    },
  });

  assert.equal(peak <= MAX_CONCURRENT_PAPERS, true, `peak ${peak} > ${MAX_CONCURRENT_PAPERS}`);
  assert.equal(peak > 1, true, 'papers are actually fetched in parallel');
  assert.equal((await store.listPapers('jnu-a', 'papers')).length, 10);
});


test('a statement timeout is retried twice with a growing pause, then gives up', async () => {
  const timeout = Object.assign(new Error('canceling statement due to statement timeout'), {
    code: '57014',
  });
  const pauses: number[] = [];
  let calls = 0;

  const value = await retryOnTimeout(
    async () => {
      calls += 1;
      if (calls < 3) throw timeout;
      return 'ok';
    },
    { sleep: async (ms) => void pauses.push(ms) }
  );

  assert.equal(value, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(pauses, [500, 1000]);

  let attempts = 0;
  await assert.rejects(
    () =>
      retryOnTimeout(
        async () => {
          attempts += 1;
          throw timeout;
        },
        { sleep: async () => undefined }
      ),
    /statement timeout/
  );
  assert.equal(attempts, 3, 'original call plus two retries');
});

test('a real error is not retried', async () => {
  let calls = 0;
  await assert.rejects(
    () =>
      retryOnTimeout(
        async () => {
          calls += 1;
          throw Object.assign(new Error('permission denied for table questions'), {
            code: '42501',
          });
        },
        { sleep: async () => undefined }
      ),
    /permission denied/
  );
  assert.equal(calls, 1);
  assert.equal(isStatementTimeout({ message: 'petit something else' }), false);
});
