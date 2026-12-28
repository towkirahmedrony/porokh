import { supabase } from './supabase';

/**
 * Server-side content version lookup, called directly against Supabase (never
 * through the Render backend) so the version check stays cheap and works even
 * when the API is cold-starting.
 *
 * The version is produced by a database trigger that bumps a token on every
 * change to the tracked tables — insert, update, delete, publish/unpublish and
 * reference changes — not merely `max(updated_at)`. If the function has not
 * been deployed yet (`PGRST202` / missing function) the helper returns `null`,
 * which callers interpret as "version unknown → revalidate the data".
 *
 * Versions requested in the same tick are sent as one `get_content_versions`
 * call, so a cold start that touches several collections pays one round trip
 * instead of one per collection.
 */
export type ContentEntity =
  | 'subjects'
  | 'chapters'
  | 'topics'
  | 'papers'
  | 'questions'
  | 'hub';

export type ContentVersionLookup = (
  entity: ContentEntity
) => Promise<string | null>;

type VersionsRpcClient = {
  rpc(
    fn: 'get_content_versions',
    args: { p_entities: string[] }
  ): Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

const versionsRpc = supabase as unknown as VersionsRpcClient;

const asVersion = (value: unknown): string | null => {
  if (typeof value === 'string' && value.length > 0) return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const key of ['version', 'token', 'content_version']) {
      const candidate = record[key];
      if (typeof candidate === 'string' && candidate) return candidate;
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        return String(candidate);
      }
    }
  }
  return null;
};

type Waiter = (version: string | null) => void;

const waiting = new Map<ContentEntity, Waiter[]>();
let flushScheduled = false;

const resolveAll = (entities: ContentEntity[], versions: Map<string, string | null>) => {
  for (const entity of entities) {
    const waiters = waiting.get(entity) ?? [];
    waiting.delete(entity);
    const version = versions.get(entity) ?? null;
    for (const resolve of waiters) resolve(version);
  }
};

const flush = async (): Promise<void> => {
  flushScheduled = false;
  const entities = [...waiting.keys()];
  if (entities.length === 0) return;

  try {
    const { data, error } = await versionsRpc.rpc('get_content_versions', {
      p_entities: entities,
    });
    const versions = new Map<string, string | null>();
    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ entity?: unknown; version?: unknown }>) {
        if (typeof row?.entity === 'string') {
          versions.set(row.entity, asVersion(row.version ?? null));
        }
      }
    }
    resolveAll(entities, versions);
  } catch {
    resolveAll(entities, new Map());
  }
};

/**
 * Returns the current version token for one entity, or `null` when the RPC is
 * not deployed / the request failed (degrade to an unconditional fetch).
 */
export const fetchContentVersion: ContentVersionLookup = (entity) =>
  new Promise<string | null>((resolve) => {
    const waiters = waiting.get(entity);
    if (waiters) {
      waiters.push(resolve);
      return;
    }
    waiting.set(entity, [resolve]);
    if (!flushScheduled) {
      flushScheduled = true;
      void Promise.resolve().then(flush);
    }
  });
