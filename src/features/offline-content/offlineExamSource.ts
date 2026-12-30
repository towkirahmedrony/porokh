import type { AdmissionAttempt, AdmissionExamPaperRow } from '@/features/admission/types/admission';
import type { ExamResultPayload, Question } from '@/features/exam/types/exam';
import type { ContentPaperPayload } from '@/features/question-bank/services/r2ContentService';
import { getOfflineContentStore } from './store';
import { gradePaper, resumeOrStartOfflineAttempt } from './offlineAttempt';
import type { OfflineAttemptRecord, OfflinePaperRecord } from './types';

/**
 * The downloaded paper as the ordinary exam flow reads it.
 *
 * This is the only place offline differs from online: the same pages, hooks and
 * components ask the server first, and this module answers with the paper kept
 * on the device when that request cannot be made. Nothing here grades, awards
 * XP or writes a score — the server does that when the queued attempt syncs.
 */

type AnyRecord = Record<string, any>;

const asRecord = (value: unknown): AnyRecord | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as AnyRecord) : null;

const asArray = (value: unknown): AnyRecord[] =>
  Array.isArray(value) ? (value.filter((item) => item && typeof item === 'object') as AnyRecord[]) : [];

const asText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null;

const asNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/**
 * One stored question, in the shape `QuestionCard`/`AdmissionExamQuestionCard`
 * already render — the same shape `mapAttemptQuestion` produces online, so the
 * screens need no offline branch.
 */
export const toOfflineQuestion = (row: AnyRecord): Question => {
  const body = asRecord(row.body);
  const textBn = asText(body?.text_bn) ?? asText(body?.text_en) ?? '';
  const comprehension = asRecord(row.comprehension);
  const subject = asRecord(row.subjects) ?? asRecord(row.subject);

  return {
    ...(row as unknown as Question),
    id: String(row.id ?? ''),
    subject_id: asText(row.subject_id),
    comprehension_id: asText(row.comprehension_id),
    subject: subject
      ? {
          id: String(subject.id ?? ''),
          name_bn: asText(subject.name_bn),
          name_en: asText(subject.name_en),
          slug: asText(subject.slug),
        }
      : null,
    text_bn: textBn,
    text: asText(body?.text_en) ?? textBn,
    body: body
      ? {
          text_bn: textBn,
          text_en: asText(body?.text_en),
          image_url: asText(body?.image_url),
        }
      : null,
    image_url: asText(body?.image_url) ?? undefined,
    comprehension: comprehension
      ? {
          id: String(comprehension.id ?? ''),
          body: String(comprehension.body ?? comprehension.body_text ?? ''),
          image_url: asText(comprehension.image_url) ?? undefined,
        }
      : undefined,
    options: asArray(row.options).map((option) => ({
      id: String(option.id ?? ''),
      text: asText(option.text_bn) ?? asText(option.text_en) ?? '',
      text_bn: asText(option.text_bn) ?? asText(option.text_en) ?? '',
      text_en: asText(option.text_en),
      image_url: asText(option.image_url),
    })),
  } as unknown as Question;
};

export const toOfflineQuestions = (payload: ContentPaperPayload): Question[] =>
  asArray(payload.questions).map(toOfflineQuestion);

/**
 * The paper's own metadata for the exam header and the timer. A downloaded
 * paper is always published and free — the download only ever stores those — so
 * the row says so rather than leaving the page to guess.
 */
export const toOfflineExamPaper = (record: OfflinePaperRecord): AdmissionExamPaperRow => {
  const paper = asRecord(record.payload.paper) ?? {};
  const title = asText(paper.title) ?? asText(paper.titleEn) ?? record.paperId;

  return {
    id: record.paperId,
    title,
    subject_id: asText(paper.subjectId),
    category: asText(paper.category) ?? 'admission',
    exam_type: null,
    meta_data: null,
    is_published: true,
    is_premium: false,
    duration_min: asNumber(paper.durationMin),
    total_marks: asNumber(paper.totalMarks),
    pass_mark: asNumber(paper.passMark),
    default_negative_marks: asNumber(paper.negativeMarks),
    start_time: null,
    end_time: null,
    created_at: null,
    subjects: null,
  };
};

/** The downloaded paper, or null when this one is not on the device. */
export const loadDownloadedPaper = async (
  paperId: string
): Promise<OfflinePaperRecord | null> => {
  if (!paperId) return null;
  try {
    const store = await getOfflineContentStore();
    return await store.getPaper(paperId);
  } catch {
    return null;
  }
};

export interface OfflineExamDataset {
  paper: OfflinePaperRecord;
  questions: Question[];
  attempt: OfflineAttemptRecord;
}

/** The downloaded paper and its questions. Read only — it starts nothing. */
export interface DownloadedExam {
  paper: OfflinePaperRecord;
  questions: Question[];
}

/** The downloaded paper and its questions, or null when it is not on the device. */
export const readDownloadedExam = async (
  paperId: string
): Promise<DownloadedExam | null> => {
  const paper = await loadDownloadedPaper(paperId);
  if (!paper) return null;

  const questions = toOfflineQuestions(paper.payload);
  if (questions.length === 0) return null;

  return { paper, questions };
};

/**
 * The local attempt for one downloaded paper: an unfinished one is resumed, a
 * new one is started with a device-generated id. That id is what the queued
 * submission carries, so the server can recognise a retry as the same attempt.
 */
export const openDownloadedExam = async (
  userId: string,
  paperId: string
): Promise<OfflineExamDataset | null> => {
  if (!userId || !paperId) return null;

  const exam = await readDownloadedExam(paperId);
  if (!exam) return null;

  const attempt = await resumeOrStartOfflineAttempt(userId, exam.paper);
  return { paper: exam.paper, questions: exam.questions, attempt };
};

/**
 * The submitted attempt in the shape the review screen already renders.
 *
 * Graded on the device from the same answer key the paper was downloaded with,
 * purely so the student can see the result straight away. The server re-grades
 * the same answers from its own copy when the attempt syncs, and that is the
 * score that counts.
 */
export const buildOfflineResult = async (
  attemptId: string
): Promise<ExamResultPayload | null> => {
  if (!attemptId) return null;

  try {
    const store = await getOfflineContentStore();
    const attempt = await store.getAttempt(attemptId);
    if (!attempt || attempt.status === 'in_progress') return null;

    const paper = await store.getPaper(attempt.paperId);
    if (!paper) return null;

    const graded = gradePaper(paper, attempt.answers);
    const negative = Number(asRecord(paper.payload.paper)?.negativeMarks ?? 0) || 0;
    const submittedAt = new Date(attempt.submittedAt ?? Date.now()).toISOString();

    return {
      id: attempt.attemptId,
      exam_id: attempt.paperId,
      score: graded.score,
      total_marks: graded.total,
      correct_count: graded.correct,
      wrong_count: graded.wrong,
      skipped_count: graded.skipped,
      time_taken: Math.max(
        0,
        Math.round(((attempt.submittedAt ?? Date.now()) - attempt.startedAt) / 1000)
      ),
      rank: null,
      submitted_at: submittedAt,
      created_at: submittedAt,
      is_timeout: attempt.deadlineAt !== null && (attempt.submittedAt ?? 0) >= attempt.deadlineAt,
      practice_mode: null,
      source_history_id: null,
      details_json: {
        questions: toOfflineQuestions(paper.payload),
        details: graded.grades.map((grade) => ({
          question_id: grade.questionId,
          selected_option: grade.selected,
          correct_option_id: grade.correctOptionIds[0] ?? null,
          is_correct: grade.isCorrect,
          marks_awarded:
            grade.selected === null
              ? 0
              : grade.isCorrect
                ? grade.marks
                : -grade.marks * negative,
          status: grade.selected === null ? 'skipped' : grade.isCorrect ? 'correct' : 'wrong',
        })),
        userAnswers: { ...attempt.answers },
        answers: { ...attempt.answers },
        correct_answers_revealed: true,
      },
    };
  } catch {
    return null;
  }
};

const remainingSeconds = (deadlineAt: number | null): number | null =>
  deadlineAt === null ? null : Math.max(0, Math.round((deadlineAt - Date.now()) / 1000));

/** The local attempt as the attempt lifecycle the exam page already consumes. */
export const toAdmissionAttempt = (
  attempt: OfflineAttemptRecord,
  questions: Question[]
): AdmissionAttempt => ({
  id: attempt.attemptId,
  exam_id: attempt.paperId,
  kind: 'exam',
  status: 'in_progress',
  started_at: new Date(attempt.startedAt).toISOString(),
  deadline_at: attempt.deadlineAt === null ? null : new Date(attempt.deadlineAt).toISOString(),
  submitted_at: null,
  server_time: new Date().toISOString(),
  seconds_remaining: remainingSeconds(attempt.deadlineAt),
  answers_draft: { ...attempt.answers },
  current_question_index: 0,
  question_ids: questions.map((question) => String(question.id)),
});
