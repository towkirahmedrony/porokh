import { getContentCache, globalScope } from '@/shared/lib/contentCache';

/**
 * Static paper content served from Cloudflare R2 through the `porokh-content`
 * Worker.
 *
 * The Worker publishes free, published, non-live papers as immutable
 * `<paperId>/<revision>.json` files behind a small manifest. Reading them here
 * takes the heavy question read off Supabase and makes the same JSON available
 * to the offline download.
 *
 * The base URL is configuration, not a constant: `VITE_CONTENT_BASE_URL`. When
 * it is missing, or any request fails, every function returns `null` and the
 * caller keeps its existing Supabase path — the feature can be switched off
 * without a code change.
 */

export const CONTENT_BASE_URL_ENV_VAR = 'VITE_CONTENT_BASE_URL';

/** Manifest revalidation window. The manifest is a few KB and 60s edge-cached. */
const MANIFEST_TTL_MS = 5 * 60 * 1000;

const MANIFEST_CACHE_KEY = 'global:content-manifest';
const ANSWERS_CACHE_KEY = 'global:content-answers';
const PAPER_CACHE_PREFIX = 'global:content-paper:';

export interface ContentManifestPaper {
  revision: string;
  title?: string | null;
  titleEn?: string | null;
  subjectId?: string | null;
  admissionUnitId?: string | null;
  examYearLabel?: string | null;
  examSession?: string | null;
  questionCount?: number | null;
  durationMin?: number | null;
  totalMarks?: number | null;
  negativeMarks?: number | null;
  updatedAt?: string | null;
}

export interface ContentManifest {
  schemaVersion: number;
  generatedAt: string;
  version: string;
  papers: Record<string, ContentManifestPaper>;
}

export interface ContentPaperPayload {
  schemaVersion: number;
  generatedAt: string;
  revision?: string;
  paper: Record<string, any>;
  questions: Record<string, any>[];
  answers: Array<{ id: string; correct_option_ids: string[] }>;
}

const readEnvBaseUrl = (): string | undefined => {
  try {
    return import.meta.env?.VITE_CONTENT_BASE_URL;
  } catch {
    return undefined;
  }
};

let runtimeBaseUrl: string | null | undefined;

/** Test/ops override; pass `null` to force the feature off. */
export const setContentBaseUrl = (value: string | null | undefined): void => {
  runtimeBaseUrl = value;
};

const normalize = (value?: string | null): string =>
  (value ?? '').trim().replace(/\/+$/, '');

/** The configured content origin, or an empty string when the feature is off. */
export const contentBaseUrl = (): string => {
  const raw = runtimeBaseUrl === undefined ? readEnvBaseUrl() : runtimeBaseUrl;
  const normalized = normalize(raw);
  if (!normalized) return '';
  return /^https?:\/\//i.test(normalized) ? normalized : '';
};

export const isRemoteContentEnabled = (): boolean => Boolean(contentBaseUrl());

const asRecord = (value: unknown): Record<string, any> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : null;

const parseManifest = (value: unknown): ContentManifest | null => {
  const record = asRecord(value);
  if (!record) return null;
  const papers = asRecord(record.papers) ?? {};
  return {
    schemaVersion: Number(record.schemaVersion) || 1,
    generatedAt: typeof record.generatedAt === 'string' ? record.generatedAt : '',
    version: typeof record.version === 'string' ? record.version : '',
    papers: papers as Record<string, ContentManifestPaper>,
  };
};

const fetchJson = async (url: string, signal?: AbortSignal): Promise<any | null> => {
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
};

/** Cached manifest, revalidated at most once per `MANIFEST_TTL_MS`. */
export const fetchContentManifest = async (
  options: { force?: boolean } = {}
): Promise<ContentManifest | null> => {
  const base = contentBaseUrl();
  if (!base) return null;

  const cache = getContentCache();
  let cached: { meta: { savedAt: number; version: string | null }; items: ContentManifest[] } | null =
    null;

  try {
    cached = await cache.getCollection<ContentManifest>(MANIFEST_CACHE_KEY);
  } catch {
    cached = null;
  }

  const latest = cached?.items?.[0] ?? null;
  if (
    latest &&
    !options.force &&
    Date.now() - (cached?.meta.savedAt ?? 0) < MANIFEST_TTL_MS
  ) {
    return latest;
  }

  const fresh = parseManifest(await fetchJson(`${base}/v1/manifest.json`));
  if (!fresh) return latest;

  try {
    await cache.putCollection<ContentManifest>({
      key: MANIFEST_CACHE_KEY,
      scope: globalScope,
      entity: 'papers',
      items: [fresh],
      version: fresh.version || null,
      updatedAt: fresh.generatedAt || null,
      idOf: () => 'manifest',
    });
  } catch {
    // A cache write failure must not break the read.
  }

  return fresh;
};

const rememberAnswers = async (
  entries: Array<{ id: string; correct_option_ids: string[] }>
): Promise<void> => {
  if (entries.length === 0) return;

  const cache = getContentCache();
  try {
    const existing = await cache.getCollection<{ id: string; correct_option_ids: string[] }>(
      ANSWERS_CACHE_KEY
    );
    const merged = new Map<string, string[]>();

    for (const entry of existing?.items ?? []) {
      if (entry?.id) merged.set(String(entry.id), entry.correct_option_ids ?? []);
    }
    for (const entry of entries) {
      if (entry?.id) {
        merged.set(String(entry.id), Array.isArray(entry.correct_option_ids) ? entry.correct_option_ids : []);
      }
    }

    const items = Array.from(merged.entries()).map(([id, correct_option_ids]) => ({
      id,
      correct_option_ids,
    }));

    await cache.putCollection({
      key: ANSWERS_CACHE_KEY,
      scope: globalScope,
      entity: 'papers',
      items,
      version: null,
      idOf: (item) => item.id,
    });
  } catch {
    // Ignore: answers stay available from Supabase.
  }
};

/** One paper payload, served from the content cache when the revision matches. */
export const fetchContentPaper = async (
  paperId: string,
  options: { force?: boolean } = {}
): Promise<ContentPaperPayload | null> => {
  const base = contentBaseUrl();
  const id = paperId.trim();
  if (!base || !id) return null;

  const manifest = await fetchContentManifest();
  const entry = manifest?.papers?.[id];
  if (!entry?.revision) return null;

  const cache = getContentCache();
  const cacheKey = `${PAPER_CACHE_PREFIX}${id}`;

  if (!options.force) {
    try {
      const cached = await cache.getCollection<ContentPaperPayload>(cacheKey);
      if (cached && cached.meta.version === entry.revision && cached.items[0]) {
        // Re-seed the answer index: it is a separate collection and may have
        // been trimmed by the size limit while the paper itself survived.
        await rememberAnswers(cached.items[0].answers ?? []);
        return cached.items[0];
      }
    } catch {
      // Fall through to the network.
    }
  }

  const fresh = asRecord(
    await fetchJson(`${base}/v1/papers/${encodeURIComponent(id)}/${entry.revision}.json`)
  );
  if (!fresh) return null;

  const payload = fresh as unknown as ContentPaperPayload;
  if (!Array.isArray(payload.questions) || payload.questions.length === 0) return null;

  try {
    await cache.putCollection<ContentPaperPayload>({
      key: cacheKey,
      scope: globalScope,
      entity: 'papers',
      items: [payload],
      version: entry.revision,
      updatedAt: payload.generatedAt ?? null,
      idOf: () => id,
    });
    await cache.enforceLimit();
  } catch {
    // Ignore cache write failures.
  }

  await rememberAnswers(payload.answers ?? []);
  return payload;
};

/**
 * Answer keys known from a previously loaded paper. Returns only the ids it can
 * answer, so the caller can request the rest from Supabase.
 */
export const readCachedAnswers = async (
  questionIds: string[]
): Promise<Array<{ questionId: string; correctOptionIds: string[] }>> => {
  if (questionIds.length === 0) return [];

  try {
    const cache = getContentCache();
    const cached = await cache.getCollection<{ id: string; correct_option_ids: string[] }>(
      ANSWERS_CACHE_KEY
    );
    if (!cached?.items?.length) return [];

    const wanted = new Set(questionIds.map((id) => id.trim()).filter(Boolean));
    const found: Array<{ questionId: string; correctOptionIds: string[] }> = [];

    for (const entry of cached.items) {
      const id = String(entry?.id ?? '');
      if (!id || !wanted.has(id)) continue;
      found.push({
        questionId: id,
        correctOptionIds: Array.isArray(entry.correct_option_ids)
          ? entry.correct_option_ids.map(String)
          : [],
      });
    }

    return found;
  } catch {
    return [];
  }
};

/** Clears the content cache (used when the base URL changes or on sign-out). */
export const clearContentCache = async (): Promise<void> => {
  try {
    const cache = getContentCache();
    await cache.deleteCollection(MANIFEST_CACHE_KEY);
    await cache.deleteCollection(ANSWERS_CACHE_KEY);
  } catch {
    // Ignore.
  }
};
