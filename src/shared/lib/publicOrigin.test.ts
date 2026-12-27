import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRODUCTION_WEB_ORIGIN,
  buildPublicUrl,
  getPublicOrigin,
  resolvePublicOrigin,
} from './publicOrigin';
import {
  PASSWORD_RECOVERY_REDIRECT_PATH,
  requestPasswordRecovery,
} from '@/features/auth/utils/passwordRecovery';

test('native Capacitor builds resolve to the production website origin', () => {
  assert.equal(
    resolvePublicOrigin({ isNative: true, currentOrigin: 'https://localhost' }),
    'https://porokh.pages.dev'
  );
  assert.equal(
    resolvePublicOrigin({ isNative: true, currentOrigin: 'capacitor://localhost' }),
    'https://porokh.pages.dev'
  );
});

test('browser deployments keep their own origin', () => {
  assert.equal(
    resolvePublicOrigin({ isNative: false, currentOrigin: 'https://porokh.pages.dev' }),
    'https://porokh.pages.dev'
  );
  assert.equal(
    resolvePublicOrigin({ isNative: false, currentOrigin: 'https://preview.porokh.pages.dev' }),
    'https://preview.porokh.pages.dev'
  );
});

test('missing, localhost and malformed origins fall back to production', () => {
  assert.equal(resolvePublicOrigin({}), PRODUCTION_WEB_ORIGIN);
  assert.equal(resolvePublicOrigin({ currentOrigin: '' }), PRODUCTION_WEB_ORIGIN);
  assert.equal(
    resolvePublicOrigin({ currentOrigin: 'https://localhost' }),
    PRODUCTION_WEB_ORIGIN
  );
  assert.equal(
    resolvePublicOrigin({ currentOrigin: 'http://localhost:3000' }),
    PRODUCTION_WEB_ORIGIN
  );
  assert.equal(resolvePublicOrigin({ currentOrigin: 'not-a-url' }), PRODUCTION_WEB_ORIGIN);
});

test('the running app resolver never returns a WebView origin', () => {
  assert.equal(getPublicOrigin(), PRODUCTION_WEB_ORIGIN);
});

test('buildPublicUrl joins paths without duplicate slashes', () => {
  assert.equal(
    buildPublicUrl('/register?ref=ABC123', { isNative: true }),
    'https://porokh.pages.dev/register?ref=ABC123'
  );
  assert.equal(
    buildPublicUrl('groups/dhaka-toppers', {
      currentOrigin: 'https://porokh.pages.dev/',
    }),
    'https://porokh.pages.dev/groups/dhaka-toppers'
  );
});

test('native password recovery targets the production reset route, not localhost', async () => {
  const calls: Array<{ email: string; redirectTo: string }> = [];
  const auth = {
    resetPasswordForEmail: async (email: string, options: { redirectTo: string }) => {
      calls.push({ email, redirectTo: options.redirectTo });
      return { error: null };
    },
  };

  await requestPasswordRecovery(
    'user@example.com',
    auth,
    resolvePublicOrigin({ isNative: true, currentOrigin: 'https://localhost' })
  );

  assert.deepEqual(calls, [
    {
      email: 'user@example.com',
      redirectTo: `https://porokh.pages.dev${PASSWORD_RECOVERY_REDIRECT_PATH}`,
    },
  ]);
});
