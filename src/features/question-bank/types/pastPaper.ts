/**
 * A past paper as the question bank reads it.
 *
 * The rows are the published `exam_papers` of one admission unit, so the paper
 * a student taps is the same paper the admission screen lists: its own title,
 * its printed duration and its negative marking. Question counts come from
 * `exam_paper_questions`, which is also what every tile and header count is
 * derived from, so a number can never describe a different set of rows than the
 * list beneath it.
 */
export interface PastPaper {
  id: string;
  title: string;
  titleEn: string | null;
  yearLabel: string | null;
  examSession: string | null;
  shift: string | null;
  paperSet: string | null;
  durationMin: number | null;
  totalMarks: number | null;
  negativeMarks: number | null;
  isPremium: boolean;
  questionCount: number;
  createdAt: string | null;
}

export interface PastPaperUnit {
  id: string;
  institutionId: string;
  nameBn: string;
  nameEn: string | null;
  code: string;
  displayOrder: number | null;
  papers: PastPaper[];
}

export interface PastPaperInstitution {
  id: string;
  nameBn: string;
  nameEn: string | null;
  shortName: string | null;
  logoUrl: string | null;
  type: string | null;
  units: PastPaperUnit[];
}

/** One row of `get_my_attempted_papers`, keyed by the paper it belongs to. */
export interface PastPaperAttemptBadge {
  examId: string;
  attempts: number;
  bestScore: number;
  totalMarks: number;
  lastAttemptAt: string | null;
}

/** One row of `get_my_paper_attempts`. */
export interface PastPaperAttempt {
  historyId: string;
  attemptNo: number;
  isOriginal: boolean;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  timeTaken: number;
  submittedAt: string | null;
}
