import test from 'node:test';
import assert from 'node:assert/strict';
import {
  groupPath,
  groupShareUrl,
  isGroupUuid,
  isValidGroupSlug,
  suggestGroupSlug,
} from './groupSlug';

test('slug validation matches the backend', () => {
  assert.equal(isValidGroupSlug('dhaka-toppers'), true);
  assert.equal(isValidGroupSlug('ab'), false);
  assert.equal(isValidGroupSlug('-nope'), false);
  assert.equal(isValidGroupSlug('Has Space'), false);
});

test('suggestions are URL safe', () => {
  assert.equal(suggestGroupSlug('Dhaka Science Squad!'), 'dhaka-science-squad');
  assert.equal(suggestGroupSlug('  '), '');
});

test('uuid detection does not confuse a slug', () => {
  assert.equal(isGroupUuid('00000000-0000-4000-8000-000000000001'), true);
  assert.equal(isGroupUuid('dhaka-toppers'), false);
});

test('paths and invite links use the slug', () => {
  assert.equal(groupPath('dhaka-toppers', 'chat'), '/groups/dhaka-toppers?tab=chat');
  assert.equal(
    groupShareUrl('dhaka-toppers'),
    'https://porokh.pages.dev/groups/dhaka-toppers'
  );
  assert.equal(
    groupShareUrl('dhaka-toppers', 'abcd1234'),
    'https://porokh.pages.dev/groups/dhaka-toppers?code=ABCD1234'
  );
});

test('group share links keep the canonical origin when it is supplied explicitly', () => {
  assert.equal(
    groupShareUrl('00000000-0000-4000-8000-000000000001', null, 'https://porokh.pages.dev/'),
    'https://porokh.pages.dev/groups/00000000-0000-4000-8000-000000000001'
  );
});
