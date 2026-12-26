/**
 * Which react-query cache entries may be written to the persisted (plaintext
 * localStorage) snapshot.
 *
 * AI chat transcripts are personal data, so every `aiChat*` query stays in the
 * in-memory cache only and is never dehydrated to disk.
 *
 * Heavy, rarely-changing content (question bank, papers, subjects) now lives in
 * the IndexedDB content cache instead, so it is deliberately excluded here and
 * never doubles into the synchronous localStorage snapshot.
 */
const HEAVY_CONTENT_ROOTS = new Set([
  'question-bank',
  'past-papers',
  'homeBanners',
  'subjects',
  'chapters',
  'curriculum-tree',
]);

export const shouldPersistQuery = (query: {
  queryKey: unknown;
  state: { status: string };
}): boolean => {
  const root = Array.isArray(query.queryKey) ? query.queryKey[0] : query.queryKey;

  if (typeof root === 'string' && root.startsWith('aiChat')) {
    return false;
  }
  if (typeof root === 'string' && HEAVY_CONTENT_ROOTS.has(root)) {
    return false;
  }

  return query.state.status === 'success';
};
