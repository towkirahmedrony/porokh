import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import {
  cancelPrefetches,
  isBackgroundDataAllowed,
  prefetchState,
  schedulePrefetch,
} from './prefetch';

/**
 * The scheduler only decides *when* a background read may run. These tests pin
 * the guarantees the screens rely on: priority order, two at a time, one run
 * per key, a skipped task stays skippable, and a failure never escapes.
 */

const flush = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));

const setConnection = (value: { saveData?: boolean; effectiveType?: string } | undefined) => {
  Object.defineProperty(globalThis.navigator, 'connection', {
    value,
    configurable: true,
  });
};

beforeEach(() => {
  cancelPrefetches();
  setConnection(undefined);
});

test('tasks run in priority order, two at a time, each key once', async () => {
  const started: string[] = [];
  let active = 0;
  let peak = 0;

  const task = (key: string, priority: 1 | 2 | 3) => ({
    key,
    priority,
    run: async () => {
      started.push(key);
      active += 1;
      peak = Math.max(peak, active);
      await flush(5);
      active -= 1;
    },
  });

  schedulePrefetch([task('low', 3), task('high-a', 1), task('high-b', 1), task('mid', 2)], {
    userId: 'u1',
  });
  // The same key queued again while it is pending must not add a second run.
  schedulePrefetch([task('mid', 2)], { userId: 'u1' });

  await flush(120);

  assert.ok(peak <= 2, `concurrency peaked at ${peak}`);
  assert.deepEqual(started, ['high-a', 'high-b', 'mid', 'low']);
  assert.deepEqual(prefetchState().completed.sort(), ['high-a', 'high-b', 'low', 'mid']);
});

test('a finished key is not queued again in the same session', async () => {
  let runs = 0;
  const task = {
    key: 'papers',
    priority: 1 as const,
    run: async () => {
      runs += 1;
    },
  };

  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);
  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);

  assert.equal(runs, 1);
});

test('cancelPrefetches drops queued work and forgets what ran (sign-out)', async () => {
  const ran: string[] = [];
  const slow = {
    key: 'slow',
    priority: 1 as const,
    run: async () => {
      await flush(20);
      ran.push('slow');
    },
  };
  const queued = {
    key: 'queued',
    priority: 3 as const,
    run: async () => {
      ran.push('queued');
    },
  };

  schedulePrefetch([slow, queued], { userId: 'u1' });
  cancelPrefetches();
  await flush(80);

  assert.deepEqual(prefetchState().queued, []);
  assert.deepEqual(prefetchState().completed, []);
  assert.ok(!ran.includes('queued'), 'cancelled work must not run');
});

test('a different owner restarts the queue', async () => {
  let runs = 0;
  const task = {
    key: 'hub',
    priority: 1 as const,
    run: async () => {
      runs += 1;
    },
  };

  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);
  schedulePrefetch([task], { userId: 'u2' });
  await flush(50);

  assert.equal(runs, 2, 'the second account gets its own prefetch');
  assert.equal(prefetchState().ownerId, 'u2');
});

test('a task that reports itself not ready does not run and stays schedulable', async () => {
  let ready = false;
  let runs = 0;
  const task = {
    key: 'hub',
    priority: 1 as const,
    when: () => ready,
    run: async () => {
      runs += 1;
    },
  };

  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);
  assert.equal(runs, 0);
  assert.ok(!prefetchState().completed.includes('hub'));

  ready = true;
  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);
  assert.equal(runs, 1);
});

test('a failed task does not throw and is queued for a later retry', async () => {
  const task = {
    key: 'flaky',
    priority: 1 as const,
    run: async () => {
      throw new Error('offline');
    },
  };

  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);

  assert.ok(prefetchState().queued.includes('flaky'));
  assert.ok(!prefetchState().completed.includes('flaky'));
  assert.equal(prefetchState().running, 0);
});

test('data saver and 2G networks hold background work', async () => {
  setConnection({ saveData: true });
  assert.equal(isBackgroundDataAllowed(), false);

  setConnection({ effectiveType: '2g' });
  assert.equal(isBackgroundDataAllowed(), false);

  setConnection({ effectiveType: '4g' });
  assert.equal(isBackgroundDataAllowed(), true);

  let runs = 0;
  setConnection({ saveData: true });
  schedulePrefetch(
    [
      {
        key: 'blocked',
        priority: 1,
        run: async () => {
          runs += 1;
        },
      },
    ],
    { userId: 'u1' }
  );
  await flush(50);
  assert.equal(runs, 0);
});

test('a failed task waits out the retry floor before trying again', async () => {
  let runs = 0;
  const task = {
    key: 'floor',
    priority: 1 as const,
    run: async () => {
      runs += 1;
      throw new Error('offline');
    },
  };

  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);
  assert.equal(runs, 1);

  // Waking the queue again (foreground / reconnect) must not retry early.
  schedulePrefetch([task], { userId: 'u1' });
  await flush(50);
  assert.equal(runs, 1);
  assert.ok(prefetchState().queued.includes('floor'));

  // Leave no retry timer behind for the test runner.
  cancelPrefetches();
});
