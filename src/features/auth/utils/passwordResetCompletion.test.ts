import test from 'node:test';
import assert from 'node:assert/strict';

import {
  completePasswordReset,
  completePasswordResetSignIn,
  hasValidResetSessionTokens,
} from './passwordResetCompletion';

const tokens = {
  access_token: 'access-token-from-backend',
  refresh_token: 'refresh-token-from-backend',
};

const createFakeAuth = () => {
  const calls = { setSession: [] as Array<{ access_token: string; refresh_token: string }>, signOut: 0 };
  return {
    calls,
    auth: {
      setSession: async (value: { access_token: string; refresh_token: string }) => {
        calls.setSession.push(value);
        return {
          data: {
            session: {
              access_token: value.access_token,
              user: { id: 'user-1' },
            },
          },
          error: null,
        };
      },
      signOut: async () => {
        calls.signOut += 1;
        return { error: null };
      },
    },
  };
};

test('valid recovery code -> password update -> automatically authenticated', async () => {
  const { calls, auth } = createFakeAuth();
  const order: string[] = [];

  const session = await completePasswordReset({
    resetToken: 'signed-reset-token',
    password: 'new-password-123',
    resetPassword: async () => {
      order.push('password-updated');
      return tokens;
    },
    auth: {
      setSession: async (value) => {
        order.push('session-applied');
        return auth.setSession(value);
      },
    },
  });

  assert.equal(session.access_token, tokens.access_token);
  assert.deepEqual(order, ['password-updated', 'session-applied']);
  assert.deepEqual(calls.setSession, [tokens]);
  assert.equal(calls.signOut, 0);
});

test('invalid recovery code -> no authentication session is applied', async () => {
  const { calls, auth } = createFakeAuth();

  await assert.rejects(
    () =>
      completePasswordReset({
        resetToken: 'signed-reset-token',
        password: 'new-password-123',
        resetPassword: async () => {
          throw new Error('INVALID_CODE');
        },
        auth,
      }),
    /INVALID_CODE/
  );
  assert.equal(calls.setSession.length, 0);
});

test('expired recovery code -> no authentication session is applied', async () => {
  const { calls, auth } = createFakeAuth();

  await assert.rejects(
    () =>
      completePasswordReset({
        resetToken: 'signed-reset-token',
        password: 'new-password-123',
        resetPassword: async () => {
          throw new Error('EXPIRED');
        },
        auth,
      }),
    /EXPIRED/
  );
  assert.equal(calls.setSession.length, 0);
});

test('password update failure -> no false success and no session', async () => {
  const { calls, auth } = createFakeAuth();

  await assert.rejects(
    () =>
      completePasswordReset({
        resetToken: 'signed-reset-token',
        password: 'new-password-123',
        resetPassword: async () => {
          throw new Error('Unable to reset password');
        },
        auth,
      }),
    /Unable to reset password/
  );
  assert.equal(calls.setSession.length, 0);
});

test('missing or rejected session tokens never authenticate the user', async () => {
  const { calls, auth } = createFakeAuth();

  assert.equal(hasValidResetSessionTokens({ access_token: '', refresh_token: 'x' }), false);
  await assert.rejects(() => completePasswordResetSignIn(null, auth), /Missing authenticated/);
  await assert.rejects(
    () =>
      completePasswordResetSignIn(tokens, {
        setSession: async () => ({ data: { session: null }, error: new Error('rejected') }),
      }),
    /Could not establish/
  );
  assert.equal(calls.setSession.length, 0);
});

test('successful recovery session survives navigation without sign-out', async () => {
  const { calls, auth } = createFakeAuth();

  await completePasswordResetSignIn(tokens, auth);
  // Simulate moving to the dashboard after the reset screen unmounts: the
  // helper must not clear or mutate the session it just accepted.
  assert.equal(hasValidResetSessionTokens(tokens), true);
  assert.equal(calls.signOut, 0);
  assert.equal(calls.setSession.length, 1);
});
