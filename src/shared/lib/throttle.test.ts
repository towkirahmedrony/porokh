import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createThrottle } from './throttle';

/**
 * The resume throttle: at most one refresh per interval, an explicit refresh
 * counts as one, and a new account starts with a clear clock.
 */

const MINUTE = 60 * 1000;

test('allows the first call and blocks a second call inside the interval', () => {
  const throttle = createThrottle(MINUTE);

  assert.equal(throttle.allow(1_000_000), true);
  assert.equal(throttle.allow(1_000_000 + 30_000), false);
  assert.equal(throttle.allow(1_000_000 + MINUTE - 1), false);
});

test('allows again once the interval has passed', () => {
  const throttle = createThrottle(MINUTE);

  assert.equal(throttle.allow(1_000_000), true);
  assert.equal(throttle.allow(1_000_000 + MINUTE), true);
  assert.equal(throttle.allow(1_000_000 + MINUTE + 10_000), false);
});

test('mark() counts an explicit refresh, so a resume right after it is skipped', () => {
  const throttle = createThrottle(MINUTE);

  throttle.mark(1_000_000);
  assert.equal(throttle.allow(1_000_000 + 20_000), false);
  assert.equal(throttle.allow(1_000_000 + MINUTE + 1), true);
});

test('reset() clears the clock for a new account', () => {
  const throttle = createThrottle(MINUTE);

  assert.equal(throttle.allow(1_000_000), true);
  assert.equal(throttle.allow(1_000_000 + 5_000), false);

  throttle.reset();
  assert.equal(throttle.allow(1_000_000 + 5_000), true);
});
