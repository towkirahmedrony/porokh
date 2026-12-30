import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setOfflineContentStore } from './store';
import { buildOfflineLog } from './offlineLog';
import {
  loadDownloadedPaper,
  toReaderAnswerKeys,
  toReaderQuestions,
  toReaderSequence,
} from './downloadedPaper';
import type {
  OfflineAttemptRecord,
  OfflineContentKind,
  OfflinePaperRecord,
  UnitDownloadRecord,
} from './types';

/**
 * Reading a downloaded paper with the network fully blocked.
 *
 * The published file is the same row shape the question-bank RPC returns, so the
 * reader's own mapper must turn it into the questions the online screen renders
 * — body, options, explanation, passage — with no request of any kind.
 */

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

  async putAttempt() {}
  async getAttempt() {
    return null;
  }
  async listAttempts() {
    return [];
  }
  async deleteAttempt() {}
}

const downloadedPaper = {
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
        type: 'MCQ',
        body: { text_bn: 'প্রশ্ন এক', text_en: 'Question one' },
        options: [
          { id: 1, text_bn: 'ক', text_en: 'A' },
          { id: '2', text_bn: 'খ', text_en: 'B' },
        ],
        explanation: { bn: 'কারণ', en: 'reason' },
        comprehension_id: 'c1',
        comprehension: { id: 'c1', body: 'একটি অনুচ্ছেদ', image_url: null },
        subjects: { id: 's1', name_bn: 'বাংলা', name_en: 'Bangla', slug: 'bangla', is_premium: false },
        chapters: null,
        topics: null,
        levels: ['admission'],
        tracks: [],
        exam_year: '2024-25',
        institution: { id: 'i1', name_bn: 'জবি', short_name: 'জবি' },
        admission_unit: { id: 'u1', name_bn: 'ক ইউনিট', code: 'A' },
        sequence: 1,
        marks: 1,
      },
      {
        id: 'q2',
        type: 'MCQ',
        body: { text_bn: 'প্রশ্ন দুই' },
        options: [{ id: '1', text_bn: 'ক' }],
        explanation: null,
        comprehension_id: null,
        comprehension: null,
        subjects: { id: 's1', name_bn: 'বাংলা', name_en: 'Bangla', slug: 'bangla', is_premium: false },
        chapters: null,
        topics: null,
        levels: ['admission'],
        tracks: [],
        exam_year: '2024-25',
        institution: null,
        admission_unit: null,
        sequence: 2,
        marks: 1,
      },
    ],
    answers: [
      { id: 'q1', correct_option_ids: ['2'] },
      { id: 'q2', correct_option_ids: ['1'] },
    ],
  },
} as unknown as OfflinePaperRecord;

const blockNetwork = (): (() => number) => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    throw new Error('NETWORK_BLOCKED');
  }) as typeof globalThis.fetch;
  return () => {
    globalThis.fetch = original;
    return calls;
  };
};

test('a downloaded paper renders as the reader’s own questions, with no network', async () => {
  const store = new MemoryStore();
  store.papers.push(downloadedPaper);
  setOfflineContentStore(store);
  const networkCalls = blockNetwork();

  try {
    const record = await loadDownloadedPaper('jnu-a-2024-25-shift-3');
    assert.ok(record, 'the paper is read from the device');

    const questions = toReaderQuestions(record);
    assert.equal(questions.length, 2);

    const first = questions[0];
    assert.equal(first.body.text_bn, 'প্রশ্ন এক');
    assert.equal(first.options[1].text_bn, 'খ');
    assert.equal(first.explanation?.bn, 'কারণ');
    assert.equal(first.subjectNameBn, 'বাংলা');
    assert.equal(first.institutionShortName, 'জবি');
    assert.equal(first.examYear, '2024-25');
    assert.equal(first.isLocked, false, 'a downloaded row is never a locked row');

    // The passage travels with the paper.
    const passage = (first as unknown as { comprehension?: { body?: string } }).comprehension;
    assert.equal(passage?.body, 'একটি অনুচ্ছেদ');

    // Printed order and the answer key come from the same file.
    const sequence = toReaderSequence(record);
    assert.equal(sequence.get('q1'), 1);
    assert.equal(sequence.get('q2'), 2);

    const answers = toReaderAnswerKeys(record);
    assert.deepEqual(answers.get('q1'), ['2']);
    assert.deepEqual(answers.get('q2'), ['1']);

    assert.equal(networkCalls(), 0, 'no request may be made for a downloaded paper');
  } finally {
    setOfflineContentStore(null);
  }
});

test('the failure log carries build, paper, step and error and nothing else', () => {
  const log = buildOfflineLog({
    step: 'open',
    paperId: 'jnu-a-2024-25-shift-3',
    error: new Error('SQLITE_CORRUPT: database disk image is malformed'),
    buildId: 'abc1234def567890',
  });

  assert.match(log, /^porokh offline log\n/);
  assert.match(log, /build: abc1234def567890/);
  assert.match(log, /paper: jnu-a-2024-25-shift-3/);
  assert.match(log, /step: open/);
  assert.match(log, /SQLITE_CORRUPT/);

  // No credential or personal data can appear in it.
  for (const secret of ['token', 'Bearer', 'email', '@', 'apikey', 'authorization']) {
    assert.equal(log.toLowerCase().includes(secret.toLowerCase()), false, secret);
  }
});
