# Content cache + connectivity notes

## Redis (Render)
`GET /api/v1/system/cache-stats` (admin) shows:
- configured: true, prefix porokh:prod:v1:
- breakerState: **open** (reason: failures), opens: 7
- counters: commands 11, hits 0, misses 8, transportFailures 11

So Redis env vars exist on Render but every command fails at the transport
layer; the circuit breaker is open and the cache is effectively inactive
(cache hits are 0). Fixing this needs the Upstash URL/token checked on Render
(cannot be read from here).

## Content version SQL
Proposed in porokh-backend/docs/CONTENT_VERSION_SQL.md. Not applied.
Client calls Supabase `get_content_version(p_entity)` directly; while the RPC
is missing (404) the version is null and the cache revalidates unconditionally.
