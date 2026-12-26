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

type VersionRpcClient = {
  rpc(
    fn: 'get_content_version',
    args: { p_entity: string }
  ): Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

const versionRpc = supabase as unknown as VersionRpcClient;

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

/**
 * Returns the current version token for one entity, or `null` when the RPC is
 * not deployed / the request failed (degrade to an unconditional fetch).
 */
export const fetchContentVersion: ContentVersionLookup = async (entity) => {
  try {
    const { data, error } = await versionRpc.rpc('get_content_version', {
      p_entity: entity,
    });
    if (error) return null;
    return asVersion(data);
  } catch {
    return null;
  }
};
