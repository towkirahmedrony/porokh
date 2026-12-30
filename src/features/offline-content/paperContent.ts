import {
  fetchContentPaper,
  type ContentPaperPayload,
} from '@/features/question-bank/services/r2ContentService';
import { buildQuestionBankV3Args } from '@/features/question-bank/services/questionBankRequest';
import { DEFAULT_QUESTION_BANK_FILTERS } from '@/features/question-bank/types/questionBank';

/**
 * Where one paper's offline payload comes from.
 *
 * The static content cache (R2 through the `porokh-content` Worker) is the
 * preferred source: one immutable file, no question reads on the database. It
 * is not the only source — the cache only lists what the publisher last wrote,
 * and it holds nothing at all when that publisher has not run since the data
 * moved. A download that only ever read the cache therefore failed for every
 * paper with the same message.
 *
 * So the fallback is the reader's own path, the same student RPC the question
 * bank uses while online: `get_student_question_bank_v3` scoped by paper, the
 * paper's own order and marks from `exam_paper_questions`, and the answer key
 * from `get_student_question_bank_answers`. Everything it returns is what the
 * signed-in student may already see, so nothing is unlocked by downloading.
 */

/** Everything the paper card already knows, used to describe the payload. */
export interface OfflinePaperMeta {
  id: string;
  title?: string | null;
  titleEn?: string | null;
  examYearLabel?: string | null;
  examSession?: string | null;
  durationMin?: number | null;
  totalMarks?: number | null;
  negativeMarks?: number | null;
  questionCount?: number | null;
}

/** Rows per RPC page. The server caps a page at 50. */
const PAGE_LIMIT = 50;
/** Safety stop: 30 pages is 1500 questions for one paper. */
const MAX_PAGES = 30;

const asArray = (value: unknown): any[] => (Array.isArray(value) ? value : []);

const logFailure = (what: string, error: unknown): void => {
  // Kept in the console on purpose: a failed download must be diagnosable from
  // the device alone, not only from a database log.
  console.error(`[offline-download] ${what}`, error);
};

const readRpcError = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof (error as { message?: unknown })?.message === 'string'
      ? String((error as { message: string }).message)
      : 'RPC_FAILED';

/** Postgres `statement_timeout` (57014): the query was cancelled, not failed. */
export const isStatementTimeout = (error: unknown): boolean => {
  const code = (error as { code?: unknown })?.code;
  if (String(code ?? '') === '57014') return true;
  const message =
    error instanceof Error
      ? error.message
      : typeof (error as { message?: unknown })?.message === 'string'
        ? String((error as { message: string }).message)
        : '';
  return /statement timeout|canceling statement due to statement timeout/i.test(message);
};

/** Retries a statement timeout only — a real error (permission, missing RPC) is not.
 *
 * One exam-scoped page took ~3s on a cold cache with 8s of budget, so the first
 * page of a paper can be cancelled by a busy database. Two retries with a
 * growing pause let it through instead of failing the whole unit.
 */
export const retryOnTimeout = async <T>(
  work: () => Promise<T>,
  options: { retries?: number; baseDelayMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<T> => {
  const retries = options.retries ?? 2;
  const baseDelayMs = options.baseDelayMs ?? 500;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let attempt = 0;
  for (;;) {
    try {
      return await work();
    } catch (error) {
      if (!isStatementTimeout(error) || attempt >= retries) throw error;
      attempt += 1;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
};

/** Every visible row of one paper, paged through the student RPC.
 *
 * Pages are fetched one after another — a paper's page N+1 only starts when N
 * is in, so a retry restarts that page and nothing else.
 */
const loadPaperRows = async (paperId: string): Promise<any[]> => {
  const { supabase } = await import('@/shared/lib/supabase');
  const rpc = supabase as unknown as {
    rpc: (fn: string, args: unknown) => Promise<{ data: unknown; error: unknown }>;
  };

  const rows: any[] = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const offset = rows.length;
    const pageRows = await retryOnTimeout(async () => {
      const { data, error } = await rpc.rpc(
        'get_student_question_bank_v3',
        buildQuestionBankV3Args(
          {
            ...DEFAULT_QUESTION_BANK_FILTERS,
            level: 'admission',
            allTracks: true,
            examId: paperId,
          },
          offset,
          PAGE_LIMIT
        )
      );

      if (error) {
        // Keep the driver error object so the timeout code survives, and put
        // the RPC name in the message the card prints.
        const wrapped = new Error(`question bank RPC: ${readRpcError(error)}`) as Error & {
          code?: unknown;
        };
        wrapped.code = (error as { code?: unknown })?.code;
        throw wrapped;
      }

      return asArray(data);
    });

    rows.push(...pageRows);

    if (pageRows.length < PAGE_LIMIT) break;
  }

  return rows;
};

/** The paper's printed order and per-question marks, keyed by question id. */
const loadPaperLinks = async (
  paperId: string
): Promise<Map<string, { sequence: number | null; marks: number | null }>> => {
  const { supabase } = await import('@/shared/lib/supabase');
  const { data, error } = await supabase
    .from('exam_paper_questions')
    .select('question_id, sequence, marks')
    .eq('exam_id', paperId);

  if (error) {
    logFailure('paper links read failed, keeping RPC order', error);
    return new Map();
  }

  const links = new Map<string, { sequence: number | null; marks: number | null }>();
  for (const row of (data ?? []) as any[]) {
    const id = String(row?.question_id ?? '');
    if (!id) continue;
    // A missing column is null, and Number(null) is 0 — which would sort an
    // unplaced question to the front of the paper.
    const sequence = row?.sequence === null || row?.sequence === undefined ? null : Number(row.sequence);
    const marks = row?.marks === null || row?.marks === undefined ? null : Number(row.marks);
    links.set(id, {
      sequence: sequence !== null && Number.isFinite(sequence) ? sequence : null,
      marks: marks !== null && Number.isFinite(marks) ? marks : null,
    });
  }
  return links;
};

/**
 * Why a payload cannot be stored as a downloaded paper.
 *
 * A question whose text is missing is either premium-redacted (the reader
 * RPC returns an empty body for a row the student cannot read) or part of a
 * stimulus the payload does not carry. Storing either would mark the paper as
 * downloaded while the student would find an empty question offline.
 */
export const findIncompleteQuestion = (
  payload: ContentPaperPayload
): 'LOCKED_QUESTION' | 'MISSING_STIMULUS' | null => {
  for (const question of (payload.questions ?? []) as any[]) {
    const body = question?.body ?? {};
    const text = String(body.text_bn ?? body.text_en ?? '').trim();
    const hasImage = Boolean(body.image_url);
    const options = (question?.options ?? []) as any[];

    if (!text && !hasImage && options.length === 0) return 'LOCKED_QUESTION';

    // A question that belongs to a stimulus needs the stimulus itself: the
    // offline paper cannot fetch it later.
    const comprehensionId = question?.comprehension_id ?? question?.comprehension?.id;
    const comprehensionBody = String(
      question?.comprehension?.body_text ??
        question?.comprehension?.body ??
        ''
    ).trim();
    if (comprehensionId && !comprehensionBody) return 'MISSING_STIMULUS';
  }
  return null;
};

/**
 * The payload the rest of the offline feature already understands, assembled
 * from the online reader's own reads. Shape-compatible with the static cache
 * payload: same question rows, same separate answer key.
 */
const buildPayloadFromReader = async (
  paper: OfflinePaperMeta
): Promise<ContentPaperPayload | null> => {
  const rows = await loadPaperRows(paper.id);
  if (rows.length === 0) return null;

  const links = await loadPaperLinks(paper.id);
  const questions = rows.map((row) => {
    const link = links.get(String(row?.id ?? ''));
    return {
      ...row,
      ...(link?.sequence !== undefined && link?.sequence !== null ? { sequence: link.sequence } : {}),
      ...(link?.marks !== undefined && link?.marks !== null ? { marks: link.marks } : {}),
    };
  });

  questions.sort((a, b) => {
    const left = Number(a?.sequence ?? Number.MAX_SAFE_INTEGER);
    const right = Number(b?.sequence ?? Number.MAX_SAFE_INTEGER);
    return left - right;
  });

  // Loaded on demand so this module stays importable where the app's Supabase
  // environment (and therefore the reader service) does not exist.
  const { fetchQuestionAnswers } = await import(
    '@/features/question-bank/services/questionBankService'
  );
  const answerKey = await fetchQuestionAnswers(questions.map((row) => String(row.id)));
  const answers = answerKey.map((entry) => ({
    id: entry.questionId,
    correct_option_ids: entry.correctOptionIds,
  }));

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    revision: '',
    paper: {
      id: paper.id,
      title: paper.title ?? null,
      titleEn: paper.titleEn ?? null,
      examYearLabel: paper.examYearLabel ?? null,
      examSession: paper.examSession ?? null,
      durationMin: paper.durationMin ?? null,
      totalMarks: paper.totalMarks ?? null,
      negativeMarks: paper.negativeMarks ?? null,
      questionCount: questions.length,
    },
    questions,
    answers,
  };
};

/** Static cache first, the reader's own reads second. */
export const fetchPaperPayload = async (
  paper: OfflinePaperMeta
): Promise<ContentPaperPayload | null> => {
  try {
    const cached = await fetchContentPaper(paper.id, { force: true });
    if (cached && cached.questions?.length) return cached;
  } catch (error) {
    logFailure(`static content read failed for ${paper.id}`, error);
  }

  try {
    return await buildPayloadFromReader(paper);
  } catch (error) {
    logFailure(`paper ${paper.id} could not be read`, error);
    throw error;
  }
};
