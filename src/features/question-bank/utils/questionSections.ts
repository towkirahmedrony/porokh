import type { QuestionBankQuestion } from '../types/questionBank';

/**
 * Ordering and numbering for a read screen.
 *
 * A read screen shows questions grouped by subject, but the student counts them
 * top to bottom. The two are not the same thing: a paper's subjects interleave
 * (বাংলা প্রথম পত্র, বাংলা দ্বিতীয় পত্র, first again…), so a question's place in
 * the paper is not its place on screen. Everything here works in display order,
 * which is why the numbers never jump.
 *
 * Nothing here identifies a question. Numbers are derived from position and
 * thrown away on the next render; bookmarks, reports and answer state stay keyed
 * by `question.id`.
 */

export interface NumberedQuestion {
  question: QuestionBankQuestion;
  /** 1-based, continuous across sections, in render order. */
  number: number;
}

export interface QuestionSection {
  key: string;
  label: string;
  items: NumberedQuestion[];
}

/**
 * Orders questions by the paper's own sequence.
 *
 * The read RPC orders by creation time, and a paper's questions share one
 * timestamp, so it cannot reproduce the printed order. Questions the paper does
 * not list (a subject read, or a locked paper the student cannot read the
 * sequence of) keep the order they arrived in, after the sequenced ones.
 */
export const orderByPaperSequence = (
  questions: QuestionBankQuestion[],
  sequenceById: ReadonlyMap<string, number>
): QuestionBankQuestion[] => {
  if (sequenceById.size === 0) return questions;

  const rank = (question: QuestionBankQuestion): number => {
    const sequence = sequenceById.get(question.id);
    return typeof sequence === 'number' && Number.isFinite(sequence)
      ? sequence
      : Number.MAX_SAFE_INTEGER;
  };

  // Array.prototype.sort is stable, so questions without a sequence keep the
  // server's order among themselves instead of shuffling between renders.
  return [...questions].sort((left, right) => rank(left) - rank(right));
};

/**
 * Groups an ordered list by subject and numbers it from one.
 *
 * Sections follow the order their subject first appears in the list, which for a
 * paper is the order the student meets it: the first question of that subject.
 * The number is assigned after grouping, so it counts what is on screen.
 */
export const buildNumberedSections = (
  ordered: QuestionBankQuestion[],
  labelFor: (question: QuestionBankQuestion) => string
): QuestionSection[] => {
  const sections = new Map<string, QuestionSection>();

  for (const question of ordered) {
    const key = question.subjectId ?? 'other';
    const section = sections.get(key) ?? { key, label: labelFor(question), items: [] };
    section.items.push({ question, number: 0 });
    sections.set(key, section);
  }

  let number = 0;
  for (const section of sections.values()) {
    for (const item of section.items) {
      number += 1;
      item.number = number;
    }
  }

  return [...sections.values()];
};
