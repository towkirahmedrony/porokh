import test from 'node:test';
import assert from 'node:assert/strict';

import { buildExamSections, showExamSectionHeadings } from './examSections.ts';
import type { Question } from '@/features/exam/types/exam.ts';

type Subject = { id: string; name_bn: string; name_en: string; slug: string };

const question = (
  id: string,
  subject: Subject | null,
  subjectId: string | null = subject?.id ?? null,
  comprehensionId: string | null = null
): Question =>
  ({
    id,
    subject_id: subjectId,
    subject,
    comprehension_id: comprehensionId,
    options: [],
  }) as unknown as Question;

const BANGLA_1ST: Subject = {
  id: '101',
  name_bn: 'বাংলা প্রথম পত্র',
  name_en: 'Bangla 1st',
  slug: 'bangla-1st',
};
const BANGLA_2ND: Subject = {
  id: '102',
  name_bn: 'বাংলা দ্বিতীয় পত্র',
  name_en: 'Bangla 2nd',
  slug: 'bangla-2nd',
};
const ENGLISH: Subject = {
  id: 'english',
  name_bn: 'ইংরেজি',
  name_en: 'English',
  slug: 'english',
};
const GK: Subject = {
  id: 'general_knowledge',
  name_bn: 'সাধারণ জ্ঞান',
  name_en: 'General Knowledge',
  slug: 'general-knowledge',
};
const ACCOUNTING: Subject = {
  id: 'accounting',
  name_bn: 'হিসাববিজ্ঞান',
  name_en: 'Accounting',
  slug: 'accounting',
};

test('Bangla 1st and 2nd paper share one section, titled বাংলা', () => {
  const sections = buildExamSections([
    question('q1', BANGLA_2ND),
    question('q2', BANGLA_1ST),
    question('q3', BANGLA_2ND),
    question('q4', ENGLISH),
  ]);

  assert.deepEqual(
    sections.map((section) => section.nameBn),
    ['বাংলা', 'ইংরেজি']
  );
  assert.deepEqual(
    sections[0].items.map((item) => item.question.id),
    ['q1', 'q2', 'q3']
  );
});

test('sections run Bangla, English, General Knowledge, then paper order', () => {
  const sections = buildExamSections([
    question('q1', ACCOUNTING),
    question('q2', GK),
    question('q3', ENGLISH),
    question('q4', BANGLA_2ND),
    question('q5', BANGLA_1ST),
  ]);

  assert.deepEqual(
    sections.map((section) => section.nameBn),
    ['বাংলা', 'ইংরেজি', 'সাধারণ জ্ঞান', 'হিসাববিজ্ঞান']
  );
});

test('numbers run 1..N continuously across sections', () => {
  const sections = buildExamSections([
    question('q1', BANGLA_2ND),
    question('q2', ENGLISH),
    question('q3', BANGLA_1ST),
    question('q4', GK),
    question('q5', ENGLISH),
  ]);

  assert.deepEqual(
    sections.flatMap((section) => section.items.map((item) => item.displayNo)),
    [1, 2, 3, 4, 5]
  );
  assert.deepEqual(
    sections.map((section) => section.items.map((item) => item.displayNo)),
    [[1, 2], [3, 4], [5]]
  );
});

test('questions keep the paper order inside their section', () => {
  const sections = buildExamSections([
    question('q1', ENGLISH),
    question('q2', BANGLA_2ND),
    question('q3', ENGLISH),
    question('q4', BANGLA_1ST),
  ]);

  const bangla = sections.find((section) => section.nameBn === 'বাংলা');
  assert.deepEqual(
    bangla?.items.map((item) => [item.question.id, item.index]),
    [
      ['q2', 1],
      ['q4', 3],
    ]
  );
});

test('a comprehension passage stays in one section', () => {
  const sections = buildExamSections([
    question('p1', ENGLISH, 'english', 'passage-1'),
    question('q2', BANGLA_1ST),
    question('p3', ENGLISH, 'english', 'passage-1'),
  ]);

  const english = sections.find((section) => section.nameBn === 'ইংরেজি');
  assert.deepEqual(
    english?.items.map((item) => item.question.id),
    ['p1', 'p3']
  );
});

test('questions without a subject fall into one section that is listed last', () => {
  const sections = buildExamSections([
    question('q1', null),
    question('q2', ENGLISH),
    question('q3', null),
    question('q4', null, 's-orphan'),
  ]);

  assert.deepEqual(
    sections.map((section) => section.items.map((item) => item.question.id)),
    [['q2'], ['q4'], ['q1', 'q3']]
  );
  assert.equal(sections[sections.length - 1]?.nameBn, null);
});

test('an unknown subject is titled from the payload', () => {
  const sections = buildExamSections([
    question('q1', {
      id: '999',
      name_bn: 'নতুন বিষয়',
      name_en: 'New subject',
      slug: 'new-subject',
    }),
  ]);

  assert.equal(sections[0].nameBn, 'নতুন বিষয়');
  assert.equal(sections[0].nameEn, 'New subject');
});

test('headings are only shown when there is more than one section', () => {
  assert.equal(
    showExamSectionHeadings(buildExamSections([question('q1', ENGLISH)])),
    false
  );
  assert.equal(
    showExamSectionHeadings(
      buildExamSections([question('q1', ENGLISH), question('q2', GK)])
    ),
    true
  );
});

test('an empty attempt yields no sections', () => {
  assert.deepEqual(buildExamSections([]), []);
});
