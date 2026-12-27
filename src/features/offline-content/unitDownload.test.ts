import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPaperDownloadable, selectDownloadablePapers } from './unitDownload';

/**
 * What may be downloaded. The rule mirrors the server: free, published and
 * outside any live window. A premium or scheduled paper must never end up on a
 * device from a stale manifest.
 */

const NOW = Date.parse('2026-12-27T12:00:00Z');

test('a free paper with no window can be downloaded', () => {
  assert.equal(isPaperDownloadable({ id: 'p1', title: 't' }, NOW), true);
});

test('a premium paper is never downloadable', () => {
  assert.equal(
    isPaperDownloadable({ id: 'p1', title: 't', isPremium: true }, NOW),
    false
  );
});

test('a scheduled paper is not downloadable before it starts', () => {
  const paper = {
    id: 'p1',
    title: 't',
    startTime: '2026-12-27T14:00:00Z',
    endTime: '2026-12-27T15:00:00Z',
  };
  assert.equal(isPaperDownloadable(paper, NOW), false);
});

test('a live paper is not downloadable while the exam is running', () => {
  const paper = {
    id: 'p1',
    title: 't',
    startTime: '2026-12-27T11:30:00Z',
    endTime: '2026-12-27T12:30:00Z',
  };
  assert.equal(isPaperDownloadable(paper, NOW), false);
});

test('a finished paper becomes downloadable again', () => {
  const paper = {
    id: 'p1',
    title: 't',
    startTime: '2026-12-27T08:00:00Z',
    endTime: '2026-12-27T09:00:00Z',
  };
  assert.equal(isPaperDownloadable(paper, NOW), true);
});

test('the selection keeps only the eligible papers', () => {
  const selected = selectDownloadablePapers(
    [
      { id: 'free', title: 'free' },
      { id: 'premium', title: 'premium', isPremium: true },
      { id: 'live', title: 'live', startTime: '2026-12-27T11:30:00Z', endTime: '2026-12-27T12:30:00Z' },
    ],
    NOW
  );
  assert.deepEqual(selected.map((paper) => paper.id), ['free']);
});
