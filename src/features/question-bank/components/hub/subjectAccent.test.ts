import test from 'node:test';
import assert from 'node:assert/strict';
import { SUBJECT_ACCENTS, subjectAccentFor, subjectAccentKey } from './subjectAccent';

test('a subject keeps the same accent every time it is drawn', () => {
  const keys = ['general_knowledge', 'english', '101', '102', 'finance'];

  for (const key of keys) {
    assert.deepEqual(subjectAccentFor(key), subjectAccentFor(key));
  }
});

test('the accent comes from the palette and never from a position', () => {
  const keys = ['101', '102', 'english', 'general_knowledge', 'ict'];
  const forward = keys.map(subjectAccentFor);
  const reversed = [...keys].reverse().map(subjectAccentFor).reverse();

  assert.deepEqual(forward, reversed);

  for (const accent of forward) {
    assert.ok(SUBJECT_ACCENTS.includes(accent));
  }
});

test('the palette is spread over, not piled on one hue', () => {
  const keys = Array.from({ length: 40 }, (_, index) => `subject-${index}`);
  const used = new Set(keys.map(subjectAccentFor));

  assert.ok(used.size >= 6, `expected a spread palette, saw ${used.size} of 8`);
});

test('the key prefers the English name and falls back to the id', () => {
  assert.equal(subjectAccentKey({ id: '101', labelEn: 'Bangla 1st Paper' }), 'bangla 1st paper');
  assert.equal(subjectAccentKey({ id: '101', labelEn: null }), '101');
  assert.equal(subjectAccentKey({ id: '101', labelEn: '   ' }), '101');
});
