/**
 * Display grouping for exam sections.
 *
 * A paper's paper-order sequence can interleave subjects (Bangla 1st and 2nd
 * paper alternate across the first block of the paper). Questions are shown
 * and numbered per group, so one group can span several subject rows.
 *
 * `order` pins a group to a fixed position; a group without it keeps the paper
 * order of its first question. `identifiers` accepts both the numeric subject
 * ids ('101') and the slug-style ids ('english').
 */
export interface ExamSubjectGroup {
  key: string;
  identifiers: string[];
  order?: number;
  titleBn?: string;
  titleEn?: string;
}

export const EXAM_SUBJECT_GROUPS: ExamSubjectGroup[] = [
  {
    key: 'bangla',
    identifiers: ['101', '102', 'bangla-1st', 'bangla-2nd'],
    order: 0,
    titleBn: 'বাংলা',
    titleEn: 'Bangla',
  },
  {
    key: 'english',
    identifiers: ['english'],
    order: 1,
    titleBn: 'ইংরেজি',
    titleEn: 'English',
  },
  {
    key: 'general_knowledge',
    identifiers: ['general_knowledge', 'general-knowledge'],
    order: 2,
    titleBn: 'সাধারণ জ্ঞান',
    titleEn: 'General Knowledge',
  },
  // Paper-order groups. The titles mirror `subjects.name_bn`; they are needed
  // because a submitted result snapshot carries `subject_id` without the
  // joined subject row.
  {
    key: 'accounting',
    identifiers: ['accounting'],
    titleBn: 'হিসাববিজ্ঞান',
    titleEn: 'Accounting',
  },
  {
    key: 'management',
    identifiers: ['management'],
    titleBn: 'ব্যবস্থাপনা',
    titleEn: 'Management',
  },
  {
    key: 'finance_banking_insurance',
    identifiers: ['finance_banking_insurance', 'finance-banking-insurance'],
    titleBn: 'ফিন্যান্স, ব্যাংকিং ও বীমা',
    titleEn: 'Finance, Banking & Insurance',
  },
  {
    key: 'production_marketing',
    identifiers: ['production_marketing', 'production-management-marketing'],
    titleBn: 'উৎপাদন ব্যবস্থাপনা ও বিপণন',
    titleEn: 'Production Management & Marketing',
  },
  {
    key: 'ict',
    identifiers: ['275', 'ict'],
    titleBn: 'আইসিটি',
    titleEn: 'ICT',
  },
];

/** Section for questions that carry no subject at all; always rendered last. */
export const UNGROUPED_SECTION_KEY = 'subject:others';

const normalizeIdentifier = (value: string | null | undefined): string =>
  (value ?? '').trim().toLowerCase();

const GROUPS_BY_IDENTIFIER = new Map<string, ExamSubjectGroup>();
EXAM_SUBJECT_GROUPS.forEach((group) => {
  group.identifiers.forEach((identifier) => {
    GROUPS_BY_IDENTIFIER.set(normalizeIdentifier(identifier), group);
  });
});

export const findExamSubjectGroup = (
  identifier: string | null | undefined
): ExamSubjectGroup | null =>
  GROUPS_BY_IDENTIFIER.get(normalizeIdentifier(identifier)) ?? null;
