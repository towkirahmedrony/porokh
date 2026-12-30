import test from 'node:test';
import assert from 'node:assert/strict';

import { GUARDED_SELECTOR, isGuardedTarget } from './interactionGuard.ts';

/** A minimal element stand-in: only `closest` matters to the guard. */
const elementMatching = (selector: string) => ({
  closest: (query: string) => (query === selector ? {} : null),
});

test('anchors and images are guarded against a long press or drag', () => {
  assert.equal(GUARDED_SELECTOR.includes('a[href]'), true);
  assert.equal(GUARDED_SELECTOR.includes('img'), true);

  assert.equal(isGuardedTarget(elementMatching(GUARDED_SELECTOR)), true);
});

test('plain text and non-element targets are left alone', () => {
  assert.equal(isGuardedTarget({ closest: () => null }), false);
  assert.equal(isGuardedTarget(null), false);
  assert.equal(isGuardedTarget(undefined), false);
  // A text node target has no closest(); it must not throw.
  assert.equal(isGuardedTarget({ nodeType: 3 }), false);
});
