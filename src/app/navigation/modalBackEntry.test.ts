import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MODAL_HISTORY_MARKER,
  hasModalHistoryEntry,
  modalEntryState,
} from './modalBackEntry.ts';

test('an overlay entry is recognised by its marker', () => {
  assert.equal(hasModalHistoryEntry(null), false);
  assert.equal(hasModalHistoryEntry(undefined), false);
  assert.equal(hasModalHistoryEntry({ idx: 2, key: 'abc' }), false);
  assert.equal(hasModalHistoryEntry({ [MODAL_HISTORY_MARKER]: true }), true);
});

test('the overlay entry keeps the router fields and steps the index', () => {
  const state = modalEntryState({
    usr: { from: '/support' },
    key: 'abc',
    idx: 4,
  });

  assert.deepEqual(state, {
    usr: { from: '/support' },
    key: 'abc',
    idx: 5,
    [MODAL_HISTORY_MARKER]: true,
  });
});

test('a missing or foreign state still produces a usable entry', () => {
  assert.deepEqual(modalEntryState(null), {
    idx: 1,
    [MODAL_HISTORY_MARKER]: true,
  });
  assert.deepEqual(modalEntryState('nonsense'), {
    idx: 1,
    [MODAL_HISTORY_MARKER]: true,
  });
});
