import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canStepBackForExamExit,
  clearExamActivationContext,
  consumeExamPopSuppressionFor,
  examExitBackSteps,
  getActiveExamSnapshot,
  getExamActivationPath,
  getExamBaseIdx,
  getExamGuardMarker,
  hasActiveExamSession,
  registerExamSession,
  resetExamProtectionForTests,
  setExamActivationContext,
  shouldConfirmExamExit,
  subscribeExamProtection,
  suppressNextExamPopTo,
  withExamGuardMarkerCleared,
} from './examProtection.ts';

test('exam session registration is StrictMode-safe and releases by token', () => {
  resetExamProtectionForTests();

  const first = registerExamSession('attempt-1');
  const duplicate = registerExamSession('attempt-1');
  assert.deepEqual(getActiveExamSnapshot(), ['attempt-1']);
  assert.equal(hasActiveExamSession(), true);

  // Releasing the duplicate is a no-op; only the creator's release counts.
  duplicate();
  assert.equal(hasActiveExamSession(), true);

  first();
  assert.equal(hasActiveExamSession(), false);
  assert.deepEqual(getActiveExamSnapshot(), []);
});

test('subscribers receive fresh snapshots when an exam starts and ends', () => {
  resetExamProtectionForTests();
  const snapshots: string[][] = [];
  const unsubscribe = subscribeExamProtection((ids) => snapshots.push(ids));

  const release = registerExamSession('admission-1');
  registerExamSession('battle-1');
  release();
  unsubscribe();

  assert.deepEqual(snapshots, [
    ['admission-1'],
    ['admission-1', 'battle-1'],
    ['battle-1'],
  ]);
});

test('activation context remembers the exam URL and pre-exam history index', () => {
  resetExamProtectionForTests();
  setExamActivationContext('/exam/attempt/1?tab=all#q2', 2);
  assert.equal(getExamActivationPath(), '/exam/attempt/1?tab=all#q2');
  assert.equal(getExamBaseIdx(), 2);
  clearExamActivationContext();
  assert.equal(getExamActivationPath(), null);
  assert.equal(getExamBaseIdx(), null);
});

test('popstate from a guarded sentinel asks for confirmation', () => {
  const base = { activeExamIds: ['attempt-1'] };

  assert.equal(
    shouldConfirmExamExit({
      ...base,
      historyState: { idx: 2, usr: {} },
    }),
    true
  );

  // Landing on a guarded entry (Forward) is not an exit attempt.
  assert.equal(
    shouldConfirmExamExit({
      ...base,
      historyState: { idx: 3, usr: { __pkExamGuard: 'attempt-1' } },
    }),
    false
  );

  // A marker belonging to any still-active session is also not an exit.
  assert.equal(
    shouldConfirmExamExit({
      ...base,
      activeExamIds: ['attempt-1', 'attempt-2'],
      historyState: { idx: 3, usr: { __pkExamGuard: 'attempt-2' } },
    }),
    false
  );

  // No active exam.
  assert.equal(
    shouldConfirmExamExit({
      ...base,
      activeExamIds: [],
      historyState: { idx: 2 },
    }),
    false
  );
  // A rapid second Back that overshoots the exam URL is still blocked.
  assert.equal(
    shouldConfirmExamExit({
      ...base,
      historyState: { idx: 0 },
    }),
    true
  );
});

test('exit steps skip the duplicate exam entry and never leave history', () => {
  assert.equal(examExitBackSteps(3, 2), 2);
  assert.equal(examExitBackSteps(2, 0), 3);
  assert.equal(canStepBackForExamExit(3, 2), true);
  assert.equal(canStepBackForExamExit(1, 2), false);
  assert.equal(canStepBackForExamExit(0, 1), false);
});

test('pop suppression is bound to the expected history index', () => {
  resetExamProtectionForTests();
  let calls = 0;

  suppressNextExamPopTo(2, () => {
    calls += 1;
  });

  // An unrelated POP is never swallowed and never runs the callback.
  assert.equal(consumeExamPopSuppressionFor(1), false);
  assert.equal(calls, 0);

  // An unrelated POP discards stale suppression; the intentional transition
  // re-arms it for its expected destination.
  suppressNextExamPopTo(2, () => {
    calls += 1;
  });
  assert.equal(consumeExamPopSuppressionFor(2), true);
  assert.equal(consumeExamPopSuppressionFor(2), false);
  assert.equal(calls, 1);
});

test('guard marker is read from React Router history.state.usr and clears cleanly', () => {
  const state = { idx: 2, usr: { __pkExamGuard: 'attempt-1' } };
  assert.equal(getExamGuardMarker(state), 'attempt-1');
  assert.equal(examExitBackSteps(3, 2), 2);

  const cleared = withExamGuardMarkerCleared(state);
  assert.equal(getExamGuardMarker(cleared), undefined);
  assert.equal(cleared?.idx, 2);
});
