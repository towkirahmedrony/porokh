import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldPersistQuery } from './queryPersistence';

const query = (queryKey: unknown, status = 'success') => ({ queryKey, state: { status } });

test('AI chat queries are never dehydrated to the persisted cache', () => {
  assert.equal(shouldPersistQuery(query(['aiChatSessions', 'user-1'])), false);
  assert.equal(shouldPersistQuery(query(['aiChatMessages', 'user-1', 'session-1'])), false);
  assert.equal(shouldPersistQuery(query('aiChatSessions')), false);
});

test('other successful queries keep being persisted', () => {
  assert.equal(shouldPersistQuery(query(['dashboard', 'user-1'])), true);
  assert.equal(shouldPersistQuery(query(['aiSubjects'])), true);
});

test('non-successful queries are not persisted', () => {
  assert.equal(shouldPersistQuery(query(['dashboard'], 'pending')), false);
  assert.equal(shouldPersistQuery(query(['dashboard'], 'error')), false);
});
