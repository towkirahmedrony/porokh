/**
 * Question counts for a set of exam papers, in one place.
 *
 * PostgREST caps a plain table read at 1000 rows, so counting the rows of
 * `exam_paper_questions` in one `.in('exam_id', chunk)` read silently drops
 * every paper past the slice and reports 0 for it. The RPC aggregates in SQL
 * instead, so it never hits that cap; until the `student_exam_question_counts`
 * migration is deployed, the fallback reads the same links but walks the read
 * in 1000-row pages until a short page proves the chunk is exhausted.
 *
 * Counts are optional metadata: a failed read returns an empty map (the
 * caller then reports zero/null) instead of throwing and hiding the papers.
 */

const RPC_CHUNK_SIZE = 200;
const FALLBACK_PAGE_SIZE = 1000;

export interface PaperQuestionCountRow {
  exam_id: unknown;
  question_count: unknown;
}

export interface PaperQuestionCountsClient {
  rpc(
    fn: 'student_exam_question_counts',
    args: { p_exam_ids: string[] }
  ): Promise<{ data: unknown; error: { message: string } | null }>;
  from(table: 'exam_paper_questions'): any;
}

/**
 * The client is imported lazily, and may be injected, so the pure row-to-map
 * helpers below stay importable from `node:test` — `supabase.ts` reads
 * `import.meta.env`, which only exists under Vite.
 */
let defaultClient: Promise<PaperQuestionCountsClient> | null = null;
const resolveClient = (
  client?: PaperQuestionCountsClient
): Promise<PaperQuestionCountsClient> =>
  client
    ? Promise.resolve(client)
    : (defaultClient ??= import('./supabase').then(
        (module) => module.supabase as unknown as PaperQuestionCountsClient
      ));

/** Build the exam_id -> count map from `student_exam_question_counts` rows. */
export const countsFromRpcRows = (
  rows: readonly PaperQuestionCountRow[] | null | undefined
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const row of rows ?? []) {
    if (!row || typeof row.exam_id !== 'string' || !row.exam_id) continue;
    // A BIGINT count can arrive as a string over PostgREST.
    const count = Number(row.question_count);
    if (!Number.isFinite(count)) continue;
    counts.set(row.exam_id, count);
  }
  return counts;
};

/** Add one page of `exam_paper_questions` link rows to a running count map. */
export const addLinkRows = (
  counts: Map<string, number>,
  rows: readonly { exam_id?: unknown }[] | null | undefined
): Map<string, number> => {
  for (const row of rows ?? []) {
    if (!row || typeof row.exam_id !== 'string' || !row.exam_id) continue;
    counts.set(row.exam_id, (counts.get(row.exam_id) ?? 0) + 1);
  }
  return counts;
};

const countChunkWithFallback = async (
  client: PaperQuestionCountsClient,
  chunk: string[]
): Promise<Map<string, number>> => {
  const counts = new Map<string, number>();

  for (let from = 0; ; from += FALLBACK_PAGE_SIZE) {
    const { data, error } = await client
      .from('exam_paper_questions')
      .select('exam_id')
      .in('exam_id', chunk)
      .order('exam_id')
      .order('question_id')
      .range(from, from + FALLBACK_PAGE_SIZE - 1);

    // The whole chunk is discarded on an error, as before: a partial count
    // from a truncated read is exactly the wrong number this helper avoids.
    if (error || !data) return new Map<string, number>();

    addLinkRows(counts, data);
    if (data.length < FALLBACK_PAGE_SIZE) return counts;
  }
};

const countChunk = async (
  client: PaperQuestionCountsClient,
  chunk: string[]
): Promise<Map<string, number>> => {
  try {
    const { data, error } = await client.rpc('student_exam_question_counts', {
      p_exam_ids: chunk,
    });
    if (!error && Array.isArray(data)) {
      return countsFromRpcRows(data as PaperQuestionCountRow[]);
    }
  } catch {
    // Fall through to the paginated read below.
  }
  // The fallback counts every link row, while the RPC counts only questions
  // a student can be served — visible here so a broken RPC is noticed
  // instead of silently reviving header/reader count mismatches.
  console.warn('[paperQuestionCounts] student_exam_question_counts unavailable, using link-count fallback');
  return countChunkWithFallback(client, chunk);
};

export async function fetchPaperQuestionCounts(
  examIds: string[],
  client?: PaperQuestionCountsClient
): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (examIds.length === 0) return counts;

  const chunks: string[][] = [];
  for (let index = 0; index < examIds.length; index += RPC_CHUNK_SIZE) {
    chunks.push(examIds.slice(index, index + RPC_CHUNK_SIZE));
  }

  const resolvedClient = await resolveClient(client).catch(() => null);
  if (!resolvedClient) return counts;

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      try {
        return await countChunk(resolvedClient, chunk);
      } catch {
        return new Map<string, number>();
      }
    })
  );

  for (const result of results) {
    for (const [examId, count] of result) counts.set(examId, count);
  }
  return counts;
}
