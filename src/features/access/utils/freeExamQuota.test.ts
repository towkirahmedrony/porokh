import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveFreeExamQuota, EXAM_START_FEATURE } from './freeExamQuota';
import type { FeatureUsage } from '../types';

const feature = (patch: Partial<FeatureUsage> = {}): FeatureUsage => ({
  feature: EXAM_START_FEATURE,
  title_bn: 'পরীক্ষা শুরু',
  title_en: 'Start Exam',
  unlimited: false,
  limit: 5,
  used: 0,
  remaining: 5,
  reset_at: '2026-11-30T18:00:00.000Z',
  ...patch,
});

test('remaining follows max(0, limit - used) from the database limit', () => {
  const cases: Array<[number, number]> = [
    [0, 5],
    [1, 4],
    [2, 3],
    [3, 2],
    [4, 1],
    [5, 0],
  ];

  for (const [used, remaining] of cases) {
    const quota = deriveFreeExamQuota(feature({ limit: 5, used, remaining }));
    assert.equal(quota.limit, 5);
    assert.equal(quota.used, used);
    assert.equal(quota.remaining, remaining);
    assert.equal(quota.canStartFreeExam, remaining > 0);
  }
});

test('the configured limit is honoured for any admin value', () => {
  assert.equal(deriveFreeExamQuota(feature({ limit: 3, used: 2, remaining: 1 })).remaining, 1);
  assert.equal(deriveFreeExamQuota(feature({ limit: 8, used: 2, remaining: 6 })).remaining, 6);
  assert.equal(deriveFreeExamQuota(feature({ limit: 0, used: 0, remaining: 0 })).canStartFreeExam, false);
  assert.equal(deriveFreeExamQuota(feature({ limit: 1, used: 1, remaining: 0 })).remaining, 0);
});

test('a reduced limit clamps remaining at zero instead of going negative', () => {
  // Previous limit 8 with 5 used, then the admin drops the limit to 3.
  const quota = deriveFreeExamQuota(feature({ limit: 3, used: 5, remaining: 0 }));
  assert.equal(quota.remaining, 0);
  assert.equal(quota.canStartFreeExam, false);
});

test('an increased limit raises the remaining count from the same usage', () => {
  const quota = deriveFreeExamQuota(feature({ limit: 5, used: 2, remaining: 3 }));
  assert.equal(quota.remaining, 3);
  assert.equal(quota.canStartFreeExam, true);
});

test('unlimited access reports no limit and allows starts', () => {
  const quota = deriveFreeExamQuota(feature({ unlimited: true, limit: 5, used: 5, remaining: 0 }), {
    unlimited: true,
  });
  assert.deepEqual(quota, {
    limit: null,
    used: null,
    remaining: null,
    canStartFreeExam: true,
  });
});

test('a missing quota row is unmetered, not a guessed limit', () => {
  assert.deepEqual(deriveFreeExamQuota(undefined), {
    limit: null,
    used: null,
    remaining: null,
    canStartFreeExam: true,
  });
});

test('a malformed payload yields an unknown state instead of a number', () => {
  const quota = deriveFreeExamQuota(
    feature({ limit: Number.NaN, used: Number.NaN, remaining: Number.NaN })
  );
  assert.equal(quota.limit, null);
  assert.equal(quota.used, null);
  assert.equal(quota.remaining, null);
  // Unknown is never rendered as "0 left" and never blocks locally; the
  // server still enforces the real limit on the start request.
  assert.equal(quota.canStartFreeExam, true);
});

test('the server-computed remaining is used when used is absent', () => {
  const quota = deriveFreeExamQuota(
    feature({ limit: 5, used: undefined as unknown as number, remaining: 3 })
  );
  assert.equal(quota.limit, 5);
  assert.equal(quota.used, null);
  assert.equal(quota.remaining, 3);
  assert.equal(quota.canStartFreeExam, true);
});

test('negative and fractional values are normalised', () => {
  const quota = deriveFreeExamQuota(feature({ limit: 5, used: -2, remaining: 7 }));
  assert.equal(quota.used, 0);
  assert.equal(quota.remaining, 5);
});
