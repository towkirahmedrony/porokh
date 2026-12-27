import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReferralUrl } from './referralLink';

test('a referral link uses the canonical public website origin', () => {
  assert.equal(
    buildReferralUrl('ABC123', 'https://porokh.pages.dev'),
    'https://porokh.pages.dev/register?ref=ABC123'
  );
});

test('a trailing slash on the origin is not doubled', () => {
  assert.equal(
    buildReferralUrl('ABC123', 'https://porokh.pages.dev/'),
    'https://porokh.pages.dev/register?ref=ABC123'
  );
});

test('referral codes are trimmed and URL encoded without changing the route', () => {
  assert.equal(
    buildReferralUrl('  code 123  ', 'https://porokh.pages.dev'),
    'https://porokh.pages.dev/register?ref=code%20123'
  );
});

test('without an explicit origin the production website is used', () => {
  assert.equal(
    buildReferralUrl('ABC123'),
    'https://porokh.pages.dev/register?ref=ABC123'
  );
});
