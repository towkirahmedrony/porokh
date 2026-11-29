import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionBankFacets } from '../types/questionBank';
import { openedListCount } from './subjectCounts';

const facets = (
  subjectCount: number,
  chapters: Array<{ id: string; count: number }>
): QuestionBankFacets => ({
  subject: [
    { id: 'general_knowledge', parentId: null, labelBn: 'সাধারণ জ্ঞান', labelEn: null, count: subjectCount },
  ],
  chapter: chapters.map((chapter) => ({
    id: chapter.id,
    parentId: 'general_knowledge',
    labelBn: chapter.id,
    labelEn: null,
    count: chapter.count,
  })),
  topic: [],
  institution: [],
  admission_unit: [],
  exam_year: [],
});

test('a subject counts what its list will show, not the sum of its chapters', () => {
  // Three questions of this subject have no chapter, so they appear in no
  // chapter row but are very much in the list.
  const data = facets(1163, [
    { id: 'c1', count: 700 },
    { id: 'c2', count: 460 },
  ]);

  assert.equal(openedListCount(data, 'general_knowledge', '', 1160), 1163);
});

test('a chapter counts its own questions, including those with no topic', () => {
  const data = facets(1163, [{ id: 'c1', count: 40 }]);

  assert.equal(openedListCount(data, 'general_knowledge', 'c1', 38), 40);
});

test('a missing facet falls back to the rows below it', () => {
  assert.equal(openedListCount(undefined, 'general_knowledge', '', 25), 25);
  assert.equal(openedListCount(facets(1163, []), 'general_knowledge', 'gone', 12), 12);
});
