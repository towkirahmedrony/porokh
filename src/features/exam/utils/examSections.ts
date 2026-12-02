import type { Question } from '../types/exam';
import {
  findExamSubjectGroup,
  UNGROUPED_SECTION_KEY,
  type ExamSubjectGroup,
} from '../constants/examSubjectGroups';

/** Fields the grouping needs; both question shapes of the exam screens have them. */
export interface SectionQuestion {
  id: string;
  subject_id?: string | null;
  subject?: {
    id: string;
    name_bn: string | null;
    name_en: string | null;
    slug: string | null;
  } | null;
  comprehension_id?: string | null;
}

export interface ExamSectionItem<TQuestion extends SectionQuestion = Question> {
  question: TQuestion;
  /** Position in the served attempt order; used for scroll targets. */
  index: number;
  /** 1-based number shown to the student, continuous across sections. */
  displayNo: number;
}

export interface ExamSection<TQuestion extends SectionQuestion = Question> {
  key: string;
  subjectId: string | null;
  nameBn: string | null;
  nameEn: string | null;
  items: ExamSectionItem<TQuestion>[];
}

interface WorkingSection<TQuestion extends SectionQuestion>
  extends ExamSection<TQuestion> {
  order: number | undefined;
  firstIndex: number;
}

const text = (value: string | null | undefined): string => (value ?? '').trim();

const comprehensionKeyOf = (question: SectionQuestion): string | null =>
  text(question.comprehension_id) || null;

const resolveSubject = (
  question: SectionQuestion
): { subjectId: string | null; group: ExamSubjectGroup | null } => {
  const subject = question.subject ?? null;
  const subjectId = text(subject?.id) || text(question.subject_id) || null;
  const slug = text(subject?.slug) || null;

  return {
    subjectId,
    group: findExamSubjectGroup(subjectId) ?? findExamSubjectGroup(slug),
  };
};

const sectionKeyOf = (
  subjectId: string | null,
  group: ExamSubjectGroup | null
): string => {
  if (group) return `group:${group.key}`;
  return subjectId ? `subject:${subjectId}` : UNGROUPED_SECTION_KEY;
};

/**
 * Builds the sections an exam is shown in, in display order, with the number
 * each question carries.
 *
 * Questions are grouped by subject (Bangla 1st and 2nd paper share one group),
 * ordered by their original position inside a group, and numbered 1..N
 * continuously across sections. A comprehension passage is kept in the section
 * of its first question so a reading block is never split.
 */
export const buildExamSections = <TQuestion extends SectionQuestion>(
  questions: TQuestion[]
): ExamSection<TQuestion>[] => {
  const sections = new Map<string, WorkingSection<TQuestion>>();
  const comprehensionSection = new Map<string, string>();

  questions.forEach((question, index) => {
    const { subjectId, group } = resolveSubject(question);
    const comprehensionId = comprehensionKeyOf(question);
    const comprehensionOwner = comprehensionId
      ? comprehensionSection.get(comprehensionId)
      : undefined;
    const key =
      comprehensionOwner ?? sectionKeyOf(subjectId, group);

    if (comprehensionId && !comprehensionOwner) {
      comprehensionSection.set(comprehensionId, key);
    }

    let section = sections.get(key);

    if (!section) {
      section = {
        key,
        subjectId,
        nameBn: (group?.titleBn ?? text(question.subject?.name_bn)) || null,
        nameEn: (group?.titleEn ?? text(question.subject?.name_en)) || null,
        order:
          key === UNGROUPED_SECTION_KEY ? undefined : group?.order,
        firstIndex: index,
        items: [],
      };
      sections.set(key, section);
    }

    section.nameBn = section.nameBn ?? (text(question.subject?.name_bn) || null);
    section.nameEn = section.nameEn ?? (text(question.subject?.name_en) || null);
    section.items.push({ question, index, displayNo: 0 });
  });

  // Fixed-order groups (Bangla, English, General Knowledge) first, then the
  // remaining subjects in paper order, and questions without a subject last.
  const rankOf = (section: WorkingSection<TQuestion>): number => {
    if (section.key === UNGROUPED_SECTION_KEY) return 2;
    return section.order === undefined ? 1 : 0;
  };

  const ordered = [...sections.values()].sort((a, b) => {
    const rankDelta = rankOf(a) - rankOf(b);
    if (rankDelta !== 0) return rankDelta;

    const orderDelta = (a.order ?? 0) - (b.order ?? 0);
    if (orderDelta !== 0) return orderDelta;

    return a.firstIndex - b.firstIndex;
  });

  const comprehensionStart = new Map<string, number>();
  ordered.forEach((section) => {
    section.items.forEach((item) => {
      const comprehensionId = comprehensionKeyOf(item.question);
      if (!comprehensionId) return;
      const start = comprehensionStart.get(comprehensionId);
      if (start === undefined || item.index < start) {
        comprehensionStart.set(comprehensionId, item.index);
      }
    });
  });

  const sortKeyOf = (item: ExamSectionItem<TQuestion>): number => {
    const comprehensionId = comprehensionKeyOf(item.question);
    return comprehensionId
      ? (comprehensionStart.get(comprehensionId) ?? item.index)
      : item.index;
  };

  let displayNo = 1;

  return ordered.map((section) => {
    const items = [...section.items].sort(
      (a, b) => sortKeyOf(a) - sortKeyOf(b) || a.index - b.index
    );

    items.forEach((item) => {
      item.displayNo = displayNo;
      displayNo += 1;
    });

    return {
      key: section.key,
      subjectId: section.subjectId,
      nameBn: section.nameBn,
      nameEn: section.nameEn,
      items,
    };
  });
};

/** A lone section needs no heading; repeating the paper's only subject adds
 *  a band of chrome on a narrow screen without telling the student anything.
 *  A mixed practice set with no subject labels is left as one numbered run. */
export const showExamSectionHeadings = (
  sections: ExamSection<SectionQuestion>[]
): boolean =>
  sections.length > 1 &&
  sections.some((section) => Boolean(section.nameBn || section.nameEn));

/** Stable DOM id shared by the question cards and the navigator. */
export const examQuestionAnchorId = (questionId: string): string =>
  `exam-question-${questionId}`;
