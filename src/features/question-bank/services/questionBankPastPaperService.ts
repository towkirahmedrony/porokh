import type {
  PastPaper,
  PastPaperInstitution,
  PastPaperUnit,
} from '../types/pastPaper';

/**
 * The past-paper catalog of the question bank.
 *
 * One read builds the whole tree — institution → unit → published admission
 * paper — so the home tiles, the unit grid and the paper list all print numbers
 * derived from the same rows. That is the fix for the header that once claimed
 * seven questions for a unit with no papers: the count was taken from question
 * references while the list came from `exam_papers`. Here there is only one
 * source, `exam_papers` (`category = 'admission'`, `is_published`, a unit id),
 * with question counts from `exam_paper_questions`.
 *
 * The rows come from one RPC (`get_past_paper_catalog`) instead of four
 * sequential reads (papers, counts, units, institutions). Its count applies the
 * same rule as `student_exam_question_counts` (published, active, not deleted),
 * so a paper can never advertise a number the reader disagrees with. Questions
 * themselves are never returned; the function only counts them.
 */

type CatalogRow = Record<string, unknown>;

type CatalogRpcClient = {
  rpc(
    fn: 'get_past_paper_catalog'
  ): Promise<{ data: unknown; error: { message?: string } | null }>;
};

/**
 * The RPC is newer than the committed Supabase type snapshot, so it is called
 * through this one narrow helper and every field is mapped below instead of
 * being trusted.
 *
 * The client is imported lazily so the pure tree builder below stays
 * importable from `node:test` — `supabase.ts` reads `import.meta.env`, which
 * only exists under Vite.
 */
let defaultClient: Promise<CatalogRpcClient> | null = null;
const resolveClient = (): Promise<CatalogRpcClient> =>
  (defaultClient ??= import('@/shared/lib/supabase').then(
    (module) => module.supabase as unknown as CatalogRpcClient
  ));

const asRecord = (value: unknown): CatalogRow | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as CatalogRow)
    : null;

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const asNumber = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : null;
};

const asBoolean = (value: unknown): boolean => value === true;

const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** Session labels are printed either as "2025-26" or "23-24"; both sort by start year. */
const yearScore = (label: string | null): number => {
  if (!label) return -1;
  const latin = label.replace(/[০-৯]/g, (digit) =>
    String('০১২৩৪৫৬৭৮৯'.indexOf(digit))
  );
  const four = latin.match(/(?:19|20)\d{2}/);
  if (four) return Number(four[0]);
  const two = latin.match(/\d{2}/);
  return two ? 2000 + Number(two[0]) : -1;
};

const comparePapers = (a: PastPaper, b: PastPaper): number => {
  const byYear = yearScore(b.yearLabel) - yearScore(a.yearLabel);
  if (byYear !== 0) return byYear;

  const byShift = (a.shift ?? '').localeCompare(b.shift ?? '', 'en', {
    numeric: true,
  });
  if (byShift !== 0) return byShift;

  const bySet = (a.paperSet ?? '').localeCompare(b.paperSet ?? '', 'en', {
    numeric: true,
  });
  if (bySet !== 0) return bySet;

  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
};

const toPastPaper = (row: CatalogRow): PastPaper | null => {
  const id = asString(row.paper_id);
  const title = asString(row.paper_title);
  if (!id || !title) return null;

  return {
    id,
    title,
    titleEn: asString(row.paper_title_en),
    yearLabel:
      asString(row.paper_exam_year_label) ??
      asString(row.paper_exam_session) ??
      (title.match(/(?:19|20)\d{2}(?:[-–]\d{2})?/)?.[0] ?? null),
    examSession: asString(row.paper_exam_session),
    shift: asString(row.paper_shift),
    paperSet: asString(row.paper_paper_set),
    durationMin: asNumber(row.paper_duration_min),
    totalMarks: asNumber(row.paper_total_marks),
    negativeMarks: asNumber(row.paper_default_negative_marks),
    isPremium: asBoolean(row.paper_is_premium),
    questionCount: asNumber(row.question_count) ?? 0,
    createdAt: asString(row.paper_created_at),
  };
};

/** Build the institution → unit → paper tree from the RPC rows. */
export function mapPastPaperCatalog(rows: unknown): PastPaperInstitution[] {
  const units = new Map<string, PastPaperUnit>();
  const institutions = new Map<string, PastPaperInstitution>();

  for (const raw of asArray(rows)) {
    const row = asRecord(raw);
    const paperId = asString(row?.paper_id);
    const unitId = asString(row?.unit_id);
    const institutionId = asString(row?.institution_id);
    if (!row || !paperId || !unitId || !institutionId) continue;

    const paper = toPastPaper(row);
    if (!paper) continue;

    let unit = units.get(unitId);
    if (!unit) {
      unit = {
        id: unitId,
        institutionId,
        nameBn: asString(row.unit_name_bn) ?? asString(row.unit_code) ?? '',
        nameEn: asString(row.unit_name_en),
        code: asString(row.unit_code) ?? '',
        displayOrder: asNumber(row.unit_display_order),
        papers: [],
      };
      units.set(unitId, unit);
    }
    unit.papers.push(paper);

    let institution = institutions.get(institutionId);
    if (!institution) {
      institution = {
        id: institutionId,
        nameBn: asString(row.institution_name_bn) ?? '',
        nameEn: asString(row.institution_name_en),
        shortName: asString(row.institution_short_name),
        logoUrl: asString(row.institution_logo_url),
        type: asString(row.institution_type),
        units: [],
      };
      institutions.set(institutionId, institution);
    }
  }

  for (const unit of units.values()) {
    unit.papers.sort(comparePapers);
  }

  for (const institution of institutions.values()) {
    institution.units = [...units.values()]
      .filter((unit) => unit.institutionId === institution.id)
      .sort(
        (a, b) =>
          (a.displayOrder ?? Number.MAX_SAFE_INTEGER) -
            (b.displayOrder ?? Number.MAX_SAFE_INTEGER) ||
          a.code.localeCompare(b.code, 'bn', { numeric: true })
      );
  }

  return [...institutions.values()]
    .filter((institution) => institution.units.length > 0)
    .sort(
      (a, b) =>
        paperCountOf(b) - paperCountOf(a) ||
        a.nameBn.localeCompare(b.nameBn, 'bn')
    );
}

export async function fetchPastPaperCatalog(): Promise<PastPaperInstitution[]> {
  const client = await resolveClient();
  const { data, error } = await client.rpc('get_past_paper_catalog');

  if (error) throw new Error(error.message ?? 'Past paper catalog failed');

  return mapPastPaperCatalog(data);
}

export const paperCountOf = (institution: PastPaperInstitution): number =>
  institution.units.reduce((total, unit) => total + unit.papers.length, 0);

export const questionCountOf = (institution: PastPaperInstitution): number =>
  institution.units.reduce(
    (total, unit) =>
      total + unit.papers.reduce((sum, paper) => sum + paper.questionCount, 0),
    0
  );

/** One paper anywhere in the catalog, for a deep link that arrives directly. */
export function findPastPaper(
  catalog: PastPaperInstitution[],
  paperId: string
): { institution: PastPaperInstitution; unit: PastPaperUnit; paper: PastPaper } | null {
  for (const institution of catalog) {
    for (const unit of institution.units) {
      const paper = unit.papers.find((item) => item.id === paperId);
      if (paper) return { institution, unit, paper };
    }
  }
  return null;
}

export function findPastPaperUnit(
  catalog: PastPaperInstitution[],
  unitId: string
): { institution: PastPaperInstitution; unit: PastPaperUnit } | null {
  for (const institution of catalog) {
    const unit = institution.units.find((item) => item.id === unitId);
    if (unit) return { institution, unit };
  }
  return null;
}
