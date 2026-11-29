import test from 'node:test';
import assert from 'node:assert/strict';
import type { QuestionBankQuestion } from '../types/questionBank';
import { buildNumberedSections, orderByPaperSequence } from './questionSections';

const question = (id: string, subjectId: string | null): QuestionBankQuestion =>
  ({
    id,
    subjectId,
    subjectNameBn: subjectId ? `বিষয় ${subjectId}` : null,
    subjectNameEn: subjectId ? `Subject ${subjectId}` : null,
  }) as QuestionBankQuestion;

const labelFor = (item: QuestionBankQuestion) => item.subjectNameBn ?? 'অন্যান্য';

const numbersOf = (sections: ReturnType<typeof buildNumberedSections>) =>
  sections.flatMap((section) => section.items.map((item) => item.number));

const idsOf = (sections: ReturnType<typeof buildNumberedSections>) =>
  sections.flatMap((section) => section.items.map((item) => item.question.id));

// One published paper: subjects alternate, so paper position and screen
// position only agree after grouping and renumbering.
const paper = [
  question('q1', 'bangla-1'),
  question('q2', 'bangla-2'),
  question('q3', 'bangla-1'),
  question('q4', 'bangla-2'),
  question('q5', 'bangla-1'),
];
const paperSequence = new Map([
  ['q1', 1],
  ['q2', 2],
  ['q3', 3],
  ['q4', 4],
  ['q5', 5],
]);

test('the paper sequence decides the order, not the order the rows arrived in', () => {
  const reversed = [...paper].reverse();

  const ordered = orderByPaperSequence(reversed, paperSequence);

  assert.deepEqual(
    ordered.map((item) => item.id),
    ['q1', 'q2', 'q3', 'q4', 'q5']
  );
});

test('a question the paper does not sequence keeps its place at the end', () => {
  const extra = question('q9', 'bangla-1');

  const ordered = orderByPaperSequence([extra, ...paper], paperSequence);

  assert.deepEqual(
    ordered.map((item) => item.id),
    ['q1', 'q2', 'q3', 'q4', 'q5', 'q9']
  );
});

test('sections follow first appearance and numbers run 1..N across them', () => {
  const sections = buildNumberedSections(
    orderByPaperSequence(paper, paperSequence),
    labelFor
  );

  assert.deepEqual(
    sections.map((section) => section.key),
    ['bangla-1', 'bangla-2']
  );
  assert.deepEqual(idsOf(sections), ['q1', 'q3', 'q5', 'q2', 'q4']);
  assert.deepEqual(numbersOf(sections), [1, 2, 3, 4, 5]);
});

test('a group shows consecutive numbers instead of the paper positions', () => {
  const sections = buildNumberedSections(
    orderByPaperSequence(paper, paperSequence),
    labelFor
  );

  const banglaOne = sections[0];
  assert.deepEqual(
    banglaOne.items.map((item) => item.number),
    [1, 2, 3]
  );
});

test('the next page continues the numbering instead of restarting', () => {
  const page = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, offset) =>
      question(`q${from + offset}`, 'bangla-1')
    );
  const firstPage = buildNumberedSections(page(1, 50), labelFor);
  const afterSecondPage = buildNumberedSections(page(1, 60), labelFor);

  assert.deepEqual(numbersOf(firstPage), numbersOf(firstPage).map((_, i) => i + 1));
  assert.deepEqual(
    numbersOf(afterSecondPage),
    Array.from({ length: 60 }, (_, index) => index + 1)
  );
  assert.equal(afterSecondPage[0].items[50].number, 51);
  assert.equal(afterSecondPage[0].items[50].question.id, 'q51');
});

test('a filter change renumbers the filtered list from one', () => {
  const filtered = paper.filter((item) => item.subjectId === 'bangla-2');

  const sections = buildNumberedSections(
    orderByPaperSequence(filtered, paperSequence),
    labelFor
  );

  assert.deepEqual(idsOf(sections), ['q2', 'q4']);
  assert.deepEqual(numbersOf(sections), [1, 2]);
});

test('every position is numbered exactly once', () => {
  const sections = buildNumberedSections(
    orderByPaperSequence(paper, paperSequence),
    labelFor
  );
  const numbers = numbersOf(sections);

  assert.equal(new Set(numbers).size, numbers.length);
  assert.deepEqual(numbers, numbers.map((_, index) => index + 1));
});

test('a scope without a paper keeps the server order', () => {
  const ordered = orderByPaperSequence(paper, new Map());

  assert.deepEqual(
    ordered.map((item) => item.id),
    paper.map((item) => item.id)
  );
});
