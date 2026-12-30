import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  toAdmissionAttempt,
  toOfflineExamPaper,
  toOfflineQuestions,
} from './offlineExamSource';
import type { OfflinePaperRecord } from './types';

/**
 * The downloaded paper, read by the ordinary exam flow.
 *
 * The exam page and the question card are the same components online and
 * offline, so the mapping here has to produce exactly the shape the attempt
 * endpoint returns: localized body, string option ids, the stimulus, and the
 * subject the sections are grouped by.
 */

const record = {
  paperId: 'p1',
  unitId: 'u1',
  kind: 'models',
  revision: 'r1',
  downloadedAt: '2026-12-27T00:00:00.000Z',
  payload: {
    schemaVersion: 1,
    generatedAt: '2026-12-27T00:00:00.000Z',
    paper: {
      id: 'p1',
      title: 'ঢাবি ক ইউনিট মডেল টেস্ট ১',
      titleEn: 'DU A Unit Model Test 1',
      durationMin: 60,
      totalMarks: 100,
      negativeMarks: 0.25,
    },
    questions: [
      {
        id: 'q1',
        subject_id: 's1',
        subjects: { id: 's1', name_bn: 'বাংলা', name_en: 'Bangla', slug: 'bangla' },
        comprehension_id: 'c1',
        comprehension: { id: 'c1', body: 'একটি অনুচ্ছেদ', image_url: 'data:image/png;base64,AAA' },
        body: { text_bn: 'প্রশ্ন এক', text_en: 'Question one', image_url: 'data:image/png;base64,BBB' },
        options: [
          { id: 1, text_bn: 'ক', text_en: 'A' },
          { id: '2', text_bn: 'খ', text_en: 'B' },
        ],
        marks: 1,
      },
      { id: 'q2', body: { text_bn: 'প্রশ্ন দুই' }, options: [] },
    ],
    answers: [],
  },
} as unknown as OfflinePaperRecord;

test('a downloaded question maps to the shape the exam card renders', () => {
  const [first] = toOfflineQuestions(record.payload);
  const body = first.body as {
    text_bn?: string | null;
    text_en?: string | null;
    image_url?: string | null;
  };

  assert.equal(first.id, 'q1');
  assert.equal(body.text_bn, 'প্রশ্ন এক');
  assert.equal(body.text_en, 'Question one');
  assert.equal(body.image_url, 'data:image/png;base64,BBB');
  assert.deepEqual(
    first.options.map((option) => option.id),
    ['1', '2']
  );
  assert.equal(first.options[1].text_bn, 'খ');
  assert.equal(first.comprehension?.body, 'একটি অনুচ্ছেদ');
  assert.equal(first.comprehension?.image_url, 'data:image/png;base64,AAA');
  assert.equal(first.subject?.id, 's1');
  assert.equal(first.subject?.slug, 'bangla');
});

test('the answer key is never part of the question set', () => {
  const questions = toOfflineQuestions({
    ...record.payload,
    answers: [{ id: 'q1', correct_option_ids: ['2'] }],
  } as unknown as OfflinePaperRecord['payload']);

  assert.equal(JSON.stringify(questions).includes('correct_option_ids'), false);
});

test('the paper keeps its own duration and negative marking', () => {
  const paper = toOfflineExamPaper(record);

  assert.equal(paper.id, 'p1');
  assert.equal(paper.title, 'ঢাবি ক ইউনিট মডেল টেস্ট ১');
  assert.equal(paper.duration_min, 60);
  assert.equal(paper.default_negative_marks, 0.25);
  assert.equal(paper.is_published, true);
  assert.equal(paper.is_premium, false);
});

test('the local attempt carries the device attempt id and its deadline', () => {
  const questions = toOfflineQuestions(record.payload);
  const attempt = toAdmissionAttempt(
    {
      attemptId: '11111111-2222-4333-8444-555555555555',
      userId: 'user-1',
      paperId: 'p1',
      unitId: 'u1',
      status: 'in_progress',
      startedAt: Date.parse('2026-12-27T10:00:00.000Z'),
      deadlineAt: Date.parse('2026-12-27T11:00:00.000Z'),
      submittedAt: null,
      answers: { q1: '2' },
      score: null,
      total: null,
      lastSyncAt: null,
      lastSyncError: null,
      syncAttempts: 0,
    },
    questions
  );

  assert.equal(attempt.id, '11111111-2222-4333-8444-555555555555');
  assert.equal(attempt.exam_id, 'p1');
  assert.equal(attempt.status, 'in_progress');
  assert.equal(attempt.started_at, '2026-12-27T10:00:00.000Z');
  assert.equal(attempt.deadline_at, '2026-12-27T11:00:00.000Z');
  assert.deepEqual(attempt.answers_draft, { q1: '2' });
  assert.deepEqual(attempt.question_ids, ['q1', 'q2']);
});
