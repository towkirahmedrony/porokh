import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gradePaper } from './offlineAttempt';
import type { OfflinePaperRecord } from './types';

/**
 * Local grading of an offline attempt. The server re-grades from its own copy,
 * but the student sees this number immediately, so it has to apply the same
 * rules: +marks for a correct answer, −marks × negative factor for a wrong one,
 * nothing for a skipped question.
 */

const paper = {
  paperId: 'p1',
  unitId: 'u1',
  revision: 'r1',
  downloadedAt: '2026-12-27T00:00:00.000Z',
  payload: {
    schemaVersion: 1,
    generatedAt: '2026-12-27T00:00:00.000Z',
    paper: { id: 'p1', negativeMarks: 0.25 },
    questions: [
      { id: 'q1', marks: 1 },
      { id: 'q2', marks: 1 },
      { id: 'q3', marks: 1 },
      { id: 'q4', marks: 1 },
    ],
    answers: [
      { id: 'q1', correct_option_ids: ['2'] },
      { id: 'q2', correct_option_ids: ['1'] },
      { id: 'q3', correct_option_ids: ['3'] },
      { id: 'q4', correct_option_ids: ['4'] },
    ],
  },
} as unknown as OfflinePaperRecord;

test('correct answers gain marks, wrong ones lose the negative factor', () => {
  const result = gradePaper(paper, { q1: '2', q2: '9' });

  assert.equal(result.correct, 1);
  assert.equal(result.wrong, 1);
  assert.equal(result.skipped, 2);
  assert.equal(result.total, 4);
  assert.equal(result.score, 0.75); // +1 − 0.25
});

test('a blank answer costs nothing', () => {
  const result = gradePaper(paper, {});
  assert.equal(result.skipped, 4);
  assert.equal(result.score, 0);
});

test('every answer correct scores full marks', () => {
  const result = gradePaper(paper, { q1: '2', q2: '1', q3: '3', q4: '4' });
  assert.equal(result.score, 4);
  assert.equal(result.wrong, 0);
});

test('a question with no answer key is never marked correct', () => {
  const broken = {
    ...paper,
    payload: { ...paper.payload, answers: [] },
  } as unknown as OfflinePaperRecord;
  const result = gradePaper(broken, { q1: '2' });
  assert.equal(result.correct, 0);
  assert.equal(result.wrong, 1);
});
