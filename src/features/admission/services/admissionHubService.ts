import { supabase } from '@/shared/lib/supabase';
import { readThroughCollection } from '@/shared/lib/contentCacheIO';
import { globalScope } from '@/shared/lib/contentCache';
import type {
  AdmissionBankSubjectFacet,
  AdmissionBankTopicFacet,
  AdmissionBankYearFacet,
  AdmissionHubPaper,
  AdmissionHubUnit,
  AdmissionHubUniversity,
  AdmissionUnitHubData,
} from '../types/admissionHub';

/**
 * Admission hub data access.
 *
 * The hub reads through security-definer RPCs because `public.questions` is
 * not readable by students. Both the catalog and a unit hub come back in one
 * request each, so a grid render never fans out into a query per card.
 *
 * Questions themselves are read by the question bank; this module only carries
 * the counts the admission screens print.
 */

type RpcError = {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
};
type RpcResult = { data: unknown; error: RpcError | null };

type AdmissionHubRpcClient = {
  rpc(
    fn: 'get_admission_hub_catalog',
    args?: Record<string, never>
  ): Promise<RpcResult>;
  rpc(
    fn: 'get_admission_unit_hub',
    args: { p_institution_slug: string; p_unit_code: string }
  ): Promise<RpcResult>;
};

const hubRpc = supabase as unknown as AdmissionHubRpcClient;

const asArray = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : [];

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const asString = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null;

const asInteger = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : 0;

const asOptionalInteger = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

const asOptionalNumber = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value)
    ? value
    : typeof value === 'string' && value.trim() && Number.isFinite(Number(value))
      ? Number(value)
      : null;

const asBoolean = (value: unknown): boolean => value === true;

const mapUnit = (raw: unknown): AdmissionHubUnit | null => {
  const row = asRecord(raw);
  const id = asString(row?.id);
  const nameBn = asString(row?.name_bn);
  const code = asString(row?.code);
  if (!row || !id || !nameBn || !code) return null;

  return {
    id,
    nameBn,
    nameEn: asString(row.name_en),
    code,
    displayOrder: asOptionalInteger(row.display_order),
    groupType: asString(row.group_type),
    pastPaperCount: asInteger(row.past_paper_count),
    modelTestCount: asInteger(row.model_test_count),
    questionCount: asInteger(row.question_count),
    isAvailable: asBoolean(row.is_available),
  };
};

const mapUniversity = (raw: unknown): AdmissionHubUniversity | null => {
  const row = asRecord(raw);
  const id = asString(row?.id);
  const nameBn = asString(row?.name_bn);
  const slug = asString(row?.slug);
  if (!row || !id || !nameBn || !slug) return null;

  const units = asArray(row.units)
    .map(mapUnit)
    .filter((unit): unit is AdmissionHubUnit => unit !== null);

  return {
    id,
    nameBn,
    nameEn: asString(row.name_en),
    shortName: asString(row.short_name),
    slug,
    logoUrl: asString(row.logo_url),
    location: asString(row.location),
    displayOrder: asOptionalInteger(row.display_order),
    unitCount: asInteger(row.unit_count) || units.length,
    pastPaperCount: asInteger(row.past_paper_count),
    modelTestCount: asInteger(row.model_test_count),
    questionCount: asInteger(row.question_count),
    units,
  };
};

const mapPaper = (raw: unknown): AdmissionHubPaper | null => {
  const row = asRecord(raw);
  const id = asString(row?.id);
  const title = asString(row?.title);
  const category = row?.category;
  if (
    !row ||
    !id ||
    !title ||
    (category !== 'admission' && category !== 'model_test')
  ) {
    return null;
  }

  return {
    id,
    title,
    titleEn: asString(row.title_en),
    category,
    examYearLabel: asString(row.exam_year_label),
    examSession: asString(row.exam_session),
    durationMin: asOptionalInteger(row.duration_min),
    totalMarks: asOptionalNumber(row.total_marks),
    defaultNegativeMarks: asOptionalNumber(row.default_negative_marks),
    isPremium: asBoolean(row.is_premium),
    startTime: asString(row.start_time),
    endTime: asString(row.end_time),
    questionCount: asInteger(row.question_count),
  };
};

const mapYear = (raw: unknown): AdmissionBankYearFacet | null => {
  const row = asRecord(raw);
  const label = asString(row?.label);
  if (!row || !label) return null;
  return { label, count: asInteger(row.count) };
};

const mapSubject = (raw: unknown): AdmissionBankSubjectFacet | null => {
  const row = asRecord(raw);
  const id = asString(row?.id);
  const nameBn = asString(row?.name_bn);
  if (!row || !id || !nameBn) return null;
  return {
    id,
    nameBn,
    nameEn: asString(row.name_en),
    questionCount: asInteger(row.question_count),
  };
};

const mapTopic = (raw: unknown): AdmissionBankTopicFacet | null => {
  const row = asRecord(raw);
  const id = asString(row?.id);
  const nameBn = asString(row?.name_bn);
  if (!row || !id || !nameBn) return null;
  return {
    id,
    subjectId: asString(row.subject_id),
    chapterId: asString(row.chapter_id),
    nameBn,
    nameEn: asString(row.name_en),
    questionCount: asInteger(row.question_count),
  };
};

const mapList = <T>(raw: unknown, mapper: (value: unknown) => T | null): T[] =>
  asArray(raw)
    .map(mapper)
    .filter((value): value is T => value !== null);

async function fetchAdmissionHubCatalogRemote(): Promise<
  AdmissionHubUniversity[]
> {
  const { data, error } = await hubRpc.rpc('get_admission_hub_catalog');
  if (error) throw error;

  const payload = asRecord(data);
  return mapList(payload?.universities, mapUniversity);
}

/**
 * Universities and their unit counts for the admission grid.
 *
 * The catalog is shared, rarely-changing data, so it is kept in the on-device
 * content cache and re-read only when the `hub` content version moves: opening
 * the grid again serves the stored rows without a request, and a failed
 * refresh keeps serving the last good copy.
 */
export async function fetchAdmissionHubCatalog(): Promise<
  AdmissionHubUniversity[]
> {
  const { items } = await readThroughCollection<AdmissionHubUniversity>({
    cacheKey: 'global:admission-hub:catalog',
    scope: globalScope,
    entity: 'hub',
    idOf: (item) => item.id,
    fetcher: fetchAdmissionHubCatalogRemote,
  });
  return items;
}

export async function fetchAdmissionUnitHub(
  institutionSlug: string,
  unitCode: string
): Promise<AdmissionUnitHubData | null> {
  const { data, error } = await hubRpc.rpc('get_admission_unit_hub', {
    p_institution_slug: institutionSlug,
    p_unit_code: unitCode,
  });
  if (error) throw error;
  if (data === null || data === undefined) return null;

  const payload = asRecord(data);
  const unit = asRecord(payload?.unit);
  const university = asRecord(payload?.university);
  const unitId = asString(unit?.id);
  const unitNameBn = asString(unit?.name_bn);
  const unitCodeValue = asString(unit?.code);
  const universityId = asString(university?.id);
  const universityNameBn = asString(university?.name_bn);
  const universitySlug = asString(university?.slug);

  if (
    !payload ||
    !unit ||
    !university ||
    !unitId ||
    !unitNameBn ||
    !unitCodeValue ||
    !universityId ||
    !universityNameBn ||
    !universitySlug
  ) {
    return null;
  }

  const bank = asRecord(payload.bank);

  return {
    unit: {
      id: unitId,
      nameBn: unitNameBn,
      nameEn: asString(unit.name_en),
      code: unitCodeValue,
      description: asString(unit.description),
      displayOrder: asOptionalInteger(unit.display_order),
      groupType: asString(unit.group_type),
    },
    university: {
      id: universityId,
      nameBn: universityNameBn,
      nameEn: asString(university.name_en),
      shortName: asString(university.short_name),
      slug: universitySlug,
      logoUrl: asString(university.logo_url),
    },
    pastPapers: mapList(payload.past_papers, mapPaper).filter(
      (paper) => paper.category === 'admission'
    ),
    modelTests: mapList(payload.model_tests, mapPaper).filter(
      (paper) => paper.category === 'model_test'
    ),
    bank: {
      total: asInteger(bank?.total),
      years: mapList(bank?.years, mapYear),
      subjects: mapList(bank?.subjects, mapSubject),
      topics: mapList(bank?.topics, mapTopic),
    },
  };
}

