import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIVE_EXAM_POLL_MS,
  LIVE_EXAM_STALE_MS,
  liveExamRefetchInterval,
} from './liveExamPoll';

/**
 * The live-exam flag only changes when a paper's window opens or closes, so the
 * Home screen checks it on a slow cadence and only while it is in front.
 */

test('polls every three minutes while the app is visible', () => {
  assert.equal(LIVE_EXAM_POLL_MS, 3 * 60 * 1000);
  assert.equal(liveExamRefetchInterval(true), LIVE_EXAM_POLL_MS);
});

test('stops the interval while the app is in the background', () => {
  assert.equal(liveExamRefetchInterval(false), false);
});

test('a previous answer stays fresh for two minutes', () => {
  assert.equal(LIVE_EXAM_STALE_MS, 2 * 60 * 1000);
  assert.ok(LIVE_EXAM_STALE_MS <= LIVE_EXAM_POLL_MS);
});
