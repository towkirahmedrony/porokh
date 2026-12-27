import test from 'node:test';
import assert from 'node:assert/strict';

import {
  toNativePushStatus,
  canRequestNativePermission,
  shouldLinkPushToUser,
  shouldAskOnFirstLaunch,
  isNativePushRegistered,
  buildPushDiagnostics,
  formatPushDiagnostics,
  redactPushToken,
  registrationRetryDelayMs,
} from './pushPermission.ts';

test('Firebase Messaging permission answers map to the four UI states', () => {
  assert.equal(toNativePushStatus({ receive: 'granted' }), 'granted');
  // Android 13+ before the dialog has been shown.
  assert.equal(toNativePushStatus({ receive: 'prompt' }), 'prompt');
  assert.equal(toNativePushStatus({ receive: 'prompt-with-rationale' }), 'prompt');
  // Denied once: Android will not show the dialog again.
  assert.equal(toNativePushStatus({ receive: 'denied' }), 'denied');
  assert.equal(toNativePushStatus({}), 'unsupported');
  assert.equal(toNativePushStatus({ receive: 'yes' }), 'unsupported');
});

test('a denied user is never asked again', () => {
  assert.equal(canRequestNativePermission('denied'), false);
  assert.equal(canRequestNativePermission('prompt'), true);
  assert.equal(canRequestNativePermission('granted'), false);
});

test('a device is only linked to a user when permission and a session both exist', () => {
  assert.equal(shouldLinkPushToUser('granted', 'user-1'), true);
  assert.equal(shouldLinkPushToUser('granted', null), false);
  assert.equal(shouldLinkPushToUser('denied', 'user-1'), false);
});

test('the first-launch prompt runs once and never overrides a user choice', () => {
  assert.equal(shouldAskOnFirstLaunch('prompt', false, false), true);
  // Already answered on an earlier launch.
  assert.equal(shouldAskOnFirstLaunch('prompt', true, false), false);
  // Turned off on this device; a fresh dialog would undo that decision.
  assert.equal(shouldAskOnFirstLaunch('prompt', false, true), false);
  assert.equal(shouldAskOnFirstLaunch('granted', false, false), false);
  assert.equal(shouldAskOnFirstLaunch('denied', false, false), false);
});

test('permission alone does not count as a registered device', () => {
  assert.equal(isNativePushRegistered({ token: 'fcm-token' }), true);
  // Token has not arrived yet: the backend has no address for this device.
  assert.equal(isNativePushRegistered({ token: null }), false);
  assert.equal(isNativePushRegistered({ token: '   ' }), false);
  assert.equal(isNativePushRegistered(null), false);
});

test('diagnostics report state without leaking the FCM token', () => {
  const token = 'fcm-secret-value-that-must-not-be-logged';
  const diagnostics = buildPushDiagnostics({
    initState: 'initialized',
    hasToken: true,
    permissionGranted: true,
  });

  assert.deepEqual(diagnostics, {
    initState: 'initialized',
    initialized: true,
    hasToken: true,
    permissionGranted: true,
  });

  const line = formatPushDiagnostics(diagnostics);
  assert.ok(line.startsWith('[fcm:diag] '));
  assert.equal(line.includes(token), false);

  // A build without the plugin is distinguishable from a failed initialisation.
  assert.equal(
    buildPushDiagnostics({
      initState: 'plugin_unavailable',
      hasToken: false,
      permissionGranted: false,
    }).initialized,
    false
  );
});

test('a failure is logged without the token it was carrying', () => {
  const token = 'fCm-tOkEn-1234567890:APA91b';

  assert.equal(
    redactPushToken(`Request failed with body {"fcm_token":"${token}"}`, token),
    'Request failed with body {"fcm_token":"\u00abredacted fcm token\u00bb"}'
  );

  // Nothing to strip, and a missing token, both leave the message untouched.
  assert.equal(redactPushToken('device registration failed', token), 'device registration failed');
  assert.equal(redactPushToken('device registration failed', null), 'device registration failed');
  assert.equal(redactPushToken('device registration failed', '   '), 'device registration failed');
});

test('a registration retry backs off and then stops', () => {
  assert.deepEqual(
    [0, 1, 2, 3, 4].map(registrationRetryDelayMs),
    [2000, 4000, 8000, 16000, 32000]
  );
  // Fifth attempt has been spent: no further timer, a resume starts a new budget.
  assert.equal(registrationRetryDelayMs(5), null);
  assert.equal(registrationRetryDelayMs(9), null);
});
