import assert from 'node:assert/strict';
import { test, beforeEach, afterEach } from 'node:test';
import { getContentCache } from '@/shared/lib/contentCache';
import {
  contentBaseUrl,
  fetchContentManifest,
  fetchContentPaper,
  isRemoteContentEnabled,
  readCachedAnswers,
  setContentBaseUrl,
} from './r2ContentService';

/**
 * The static content service is the R2 read path for published papers. What
 * matters is that it degrades to `null` (Supabase fallback) for every failure
 * and never caches a response it could not validate.
 */

const originalFetch = globalThis.fetch;

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const MANIFEST = {
  schemaVersion: 1,
  generatedAt: '2026-12-27T00:00:00.000Z',
  version: 'v1-1',
  papers: {
    'paper-1': { revision: 'abc123', title: 'ঢাকা বিশ্ববিদ্যালয় ২০২৫' },
  },
};

const PAPER = {
  schemaVersion: 1,
  generatedAt: '2026-12-27T00:00:00.000Z',
  revision: 'abc123',
  paper: { id: 'paper-1', questionCount: 2 },
  questions: [
    { id: 'q1', body: { text_bn: 'এক' }, options: [{ id: 1, text_bn: 'ক' }], sequence: 1 },
    { id: 'q2', body: { text_bn: 'দুই' }, options: [{ id: 1, text_bn: 'খ' }], sequence: 2 },
  ],
  answers: [
    { id: 'q1', correct_option_ids: ['1'] },
    { id: 'q2', correct_option_ids: ['1'] },
  ],
};

beforeEach(async () => {
  setContentBaseUrl('https://content.example.test');
  // The cache is a process-wide singleton (memory cache in node), so every
  // test starts from an empty store rather than from another test's paper.
  await getContentCache().clearAll();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  setContentBaseUrl(undefined);
});

test('the feature is off until a base URL is configured', () => {
  setContentBaseUrl('');
  assert.equal(contentBaseUrl(), '');
  assert.equal(isRemoteContentEnabled(), false);
});

test('a base URL with a trailing slash is normalised', () => {
  setContentBaseUrl('https://content.example.test///');
  assert.equal(contentBaseUrl(), 'https://content.example.test');
});

test('a non-http base URL is rejected instead of breaking every read', () => {
  setContentBaseUrl('content.example.test');
  assert.equal(contentBaseUrl(), '');
});

test('the manifest is read once and then served from the cache', async () => {
  let calls = 0;
  globalThis.fetch = (async (url: any) => {
    calls += 1;
    assert.match(String(url), /\/v1\/manifest\.json$/);
    return jsonResponse(MANIFEST);
  }) as typeof fetch;

  const first = await fetchContentManifest();
  const second = await fetchContentManifest();

  assert.equal(first?.papers['paper-1'].revision, 'abc123');
  assert.equal(second?.papers['paper-1'].revision, 'abc123');
  assert.equal(calls, 1);
});

test('a failed manifest request falls back to the cached copy', async () => {
  globalThis.fetch = (async () => jsonResponse(MANIFEST)) as typeof fetch;
  const cached = await fetchContentManifest();
  assert.equal(cached?.version, 'v1-1');

  // Manifest stale enough to revalidate, and the Worker is down.
  globalThis.fetch = (async () => {
    throw new Error('network down');
  }) as typeof fetch;
  const fallback = await fetchContentManifest({ force: true });
  assert.equal(fallback?.version, 'v1-1');
});

test('a paper is fetched by the manifest revision and cached', async () => {
  const requested: string[] = [];
  globalThis.fetch = (async (url: any) => {
    requested.push(String(url));
    if (String(url).endsWith('/v1/manifest.json')) return jsonResponse(MANIFEST);
    return jsonResponse(PAPER);
  }) as typeof fetch;

  const first = await fetchContentPaper('paper-1');
  const second = await fetchContentPaper('paper-1');

  assert.equal(first?.questions.length, 2);
  assert.equal(second?.questions.length, 2);
  assert.ok(requested.some((url) => url.endsWith('/v1/papers/paper-1/abc123.json')));
  assert.equal(requested.filter((url) => url.endsWith('.json') && url.includes('/papers/')).length, 1);
});

test('a paper missing from the manifest is not requested at all', async () => {
  let paperCalls = 0;
  globalThis.fetch = (async (url: any) => {
    if (String(url).includes('/papers/')) paperCalls += 1;
    return jsonResponse(MANIFEST);
  }) as typeof fetch;

  const result = await fetchContentPaper('draft-paper');
  assert.equal(result, null);
  assert.equal(paperCalls, 0);
});

test('a 404 paper returns null so the caller can use Supabase', async () => {
  globalThis.fetch = (async (url: any) => {
    if (String(url).endsWith('/v1/manifest.json')) return jsonResponse(MANIFEST);
    return jsonResponse({ error: 'not_found' }, 404);
  }) as typeof fetch;

  assert.equal(await fetchContentPaper('paper-1'), null);
});

test('an empty question list is not treated as content', async () => {
  globalThis.fetch = (async (url: any) => {
    if (String(url).endsWith('/v1/manifest.json')) return jsonResponse(MANIFEST);
    return jsonResponse({ ...PAPER, questions: [] });
  }) as typeof fetch;

  assert.equal(await fetchContentPaper('paper-1'), null);
});

test('answer keys of a loaded paper are available without another request', async () => {
  globalThis.fetch = (async (url: any) => {
    if (String(url).endsWith('/v1/manifest.json')) return jsonResponse(MANIFEST);
    return jsonResponse(PAPER);
  }) as typeof fetch;

  await fetchContentPaper('paper-1');
  const answers = await readCachedAnswers(['q1', 'q2', 'unknown']);

  assert.equal(answers.length, 2);
  assert.deepEqual(answers[0], { questionId: 'q1', correctOptionIds: ['1'] });
});
