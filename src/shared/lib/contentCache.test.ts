import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import {
  clearUserContentCache,
  getContentCache,
  globalScope,
  scopeClearGeneration,
  userScope,
} from './contentCache';

/**
 * Cache boundaries: one account's collection never answers for another, a
 * cleared scope is gone and counted, and a refresh replaces the whole
 * collection instead of merging into the previous one.
 */

const USER_A = userScope('user-a');
const USER_B = userScope('user-b');

const put = (key: string, scope: string, items: Array<{ id: string }>) =>
  getContentCache().putCollection({
    key,
    scope,
    entity: 'questions',
    items,
    version: 'v1',
    idOf: (item: { id: string }) => item.id,
  });

beforeEach(async () => {
  await getContentCache().clearAll();
});

test('a collection is only visible under its own scope', async () => {
  await put('questions:user:user-a:paper', USER_A, [{ id: 'q1' }, { id: 'q2' }]);
  await put('questions:user:user-b:paper', USER_B, [{ id: 'q3' }]);

  const a = await getContentCache().getCollection<{ id: string }>('questions:user:user-a:paper');
  assert.deepEqual(a?.items.map((item) => item.id), ['q1', 'q2']);

  await clearUserContentCache('user-a');

  assert.equal(await getContentCache().getCollection('questions:user:user-a:paper'), null);
  const b = await getContentCache().getCollection<{ id: string }>('questions:user:user-b:paper');
  assert.deepEqual(b?.items.map((item) => item.id), ['q3']);
});

test('shared catalog data is not touched when a user scope is cleared', async () => {
  await put('global:papers', globalScope, [{ id: 'p1' }]);
  await put('questions:user:user-a:paper', USER_A, [{ id: 'q1' }]);

  await clearUserContentCache('user-a');

  const shared = await getContentCache().getCollection<{ id: string }>('global:papers');
  assert.deepEqual(shared?.items.map((item) => item.id), ['p1']);
});

test('clearing a scope bumps its generation so a late read cannot write back', async () => {
  const before = scopeClearGeneration(USER_A);

  await clearUserContentCache('user-a');

  assert.equal(scopeClearGeneration(USER_A), before + 1);
  // Clearing one account never moves another account's counter.
  assert.equal(scopeClearGeneration(USER_B), 0);
});

test('a refresh replaces the whole collection instead of merging', async () => {
  await put('global:papers', globalScope, [{ id: 'p1' }, { id: 'p2' }]);
  await put('global:papers', globalScope, [{ id: 'p3' }]);

  const collection = await getContentCache().getCollection<{ id: string }>('global:papers');
  assert.deepEqual(collection?.items.map((item) => item.id), ['p3']);
  assert.equal(collection?.meta.itemCount, 1);
  assert.equal(collection?.meta.version, 'v1');
});
