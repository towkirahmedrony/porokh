import { supabase } from '@/shared/lib/supabase';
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
 * The reads are plain table selects because both tables are readable by
 * students; questions themselves are not, and the bank never reads them here.
 */

const PAPER_SELECT = `
  id,
  title,
  title_en,
  exam_year_label,
  exam_session,
  shift,
  paper_set,
  duration_min,
  total_marks,
  default_negative_marks,
  is_premium,
  created_at,
  admission_unit_id
`;

const UNIT_SELECT = `
  id,
  institution_id,
  name_bn,
  name_en,
  code,
  display_order
`;

const INSTITUTION_SELECT = `
  id,
  name_bn,
  name_en,
  short_name,
  logo_url,
  type
`;

const COUNT_CHUNK_SIZE = 120;

/**
 * `exam_papers` and `admission_units` are newer than the committed Supabase type
 * snapshot, so they are read through this one narrow helper and every field is
 * mapped below instead of being trusted.
 */
const untypedFrom = (table: 'exam_papers' | 'admission_units' | 'institutions'): any =>
  (supabase as unknown as { from: (name: string) => any }).from(table);

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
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

async function fetchQuestionCounts(examIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (examIds.length === 0) return counts;

  const chunks: string[][] = [];
  for (let index = 0; index < examIds.length; index += COUNT_CHUNK_SIZE) {
    chunks.push(examIds.slice(index, index + COUNT_CHUNK_SIZE));
  }

  const results = await Promise.all(
    chunks.map(async (chunk) => {
      const { data, error } = await supabase
        .from('exam_paper_questions')
        .select('exam_id')
        .in('exam_id', chunk);
      return { data, error };
    })
  );

  for (const result of results) {
    // A missing count must not hide the paper itself; the row then reports zero
    // questions and the paper page can still be opened.
    if (result.error || !result.data) continue;
    for (const row of result.data) {
      if (!row.exam_id) continue;
      counts.set(row.exam_id, (counts.get(row.exam_id) ?? 0) + 1);
    }
  }

  return counts;
}

const toPastPaper = (raw: unknown, count: number): PastPaper | null => {
  const row = asRecord(raw);
  const id = asString(row?.id);
  const title = asString(row?.title);
  if (!row || !id || !title) return null;

  return {
    id,
    title,
    titleEn: asString(row.title_en),
    yearLabel:
      asString(row.exam_year_label) ??
      asString(row.exam_session) ??
      (title.match(/(?:19|20)\d{2}(?:[-–]\d{2})?/)?.[0] ?? null),
    examSession: asString(row.exam_session),
    shift: asString(row.shift),
    paperSet: asString(row.paper_set),
    durationMin: asNumber(row.duration_min),
    totalMarks: asNumber(row.total_marks),
    negativeMarks: asNumber(row.default_negative_marks),
    isPremium: asBoolean(row.is_premium),
    questionCount: count,
    createdAt: asString(row.created_at),
  };
};

export async function fetchPastPaperCatalog(): Promise<PastPaperInstitution[]> {
  const { data: paperRows, error: papersError } = await untypedFrom('exam_papers')
    .select(PAPER_SELECT)
    .eq('category', 'admission')
    .eq('is_published', true)
    .not('admission_unit_id', 'is', null);

  if (papersError) throw new Error(papersError.message);

  const papers = asArray(paperRows).filter((row) => asRecord(row) !== null);
  if (papers.length === 0) return [];

  const counts = await fetchQuestionCounts(
    papers
      .map((row) => asString(asRecord(row)?.id))
      .filter((id): id is string => Boolean(id))
  );

  const unitIdSet = new Set(
    papers
      .map((row) => asString(asRecord(row)?.admission_unit_id))
      .filter((id): id is string => Boolean(id))
  );

  const unitIds = [...unitIdSet];
  const { data: unitRows, error: unitsError } = await untypedFrom('admission_units')
    .select(UNIT_SELECT)
    .in('id', unitIds);
  if (unitsError) throw new Error(unitsError.message);

  const unitsById = new Map<string, Record<string, unknown>>();
  for (const raw of asArray(unitRows)) {
    const row = asRecord(raw);
    const id = asString(row?.id);
    if (row && id) unitsById.set(id, row);
  }

  const institutionIds = [
    ...new Set(
      [...unitsById.values()]
        .map((unit) => asString(unit.institution_id))
        .filter((id): id is string => Boolean(id))
    ),
  ];

  const { data: institutionRows, error: institutionsError } =
    await untypedFrom('institutions')
      .select(INSTITUTION_SELECT)
      .in('id', institutionIds);
  if (institutionsError) throw new Error(institutionsError.message);

  const institutionsById = new Map<string, Record<string, unknown>>();
  for (const raw of asArray(institutionRows)) {
    const row = asRecord(raw);
    const id = asString(row?.id);
    if (row && id) institutionsById.set(id, row);
  }

  const units = new Map<string, PastPaperUnit>();
  const institutions = new Map<string, PastPaperInstitution>();

  for (const raw of papers) {
    const row = asRecord(raw);
    const id = asString(row?.id);
    const unitId = asString(row?.admission_unit_id);
    if (!row || !id || !unitId) continue;

    const unitRow = unitsById.get(unitId);
    const institutionId = asString(unitRow?.institution_id);
    if (!unitRow || !institutionId) continue;

    const institutionRow = institutionsById.get(institutionId);
    if (!institutionRow) continue;

    const paper = toPastPaper(row, counts.get(id) ?? 0);
    if (!paper) continue;

    let unit = units.get(unitId);
    if (!unit) {
      unit = {
        id: unitId,
        institutionId,
        nameBn: asString(unitRow.name_bn) ?? asString(unitRow.code) ?? '',
        nameEn: asString(unitRow.name_en),
        code: asString(unitRow.code) ?? '',
        displayOrder: asNumber(unitRow.display_order),
        papers: [],
      };
      units.set(unitId, unit);
    }
    unit.papers.push(paper);

    let institution = institutions.get(institutionId);
    if (!institution) {
      institution = {
        id: institutionId,
        nameBn: asString(institutionRow.name_bn) ?? '',
        nameEn: asString(institutionRow.name_en),
        shortName: asString(institutionRow.short_name),
        logoUrl: asString(institutionRow.logo_url),
        type: asString(institutionRow.type),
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
