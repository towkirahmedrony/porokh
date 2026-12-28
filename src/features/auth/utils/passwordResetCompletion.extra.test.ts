// Kept in the shared test runner as a guard against an accidental sign-out
// regression in the automatic password-reset login path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const authDir = join(here, '..');

test('password reset completion paths do not call signOut', () => {
  const forgot = readFileSync(join(authDir, 'pages/ForgotPassword.tsx'), 'utf8');
  const controller = readFileSync(join(authDir, 'hooks/useChangePasswordController.ts'), 'utf8');
  assert.equal(/signOut\s*\(/.test(forgot), false);
  assert.equal(/signOut\s*\(/.test(controller), false);
});

test('existing login and logout handlers remain present', () => {
  const login = readFileSync(join(authDir, 'components/LoginForm.tsx'), 'utf8');
  const provider = readFileSync(join(authDir, 'context/AuthProvider.tsx'), 'utf8');
  assert.ok(login.includes('signInWithPassword'));
  assert.ok(provider.includes('supabase.auth.signOut()'));
});
