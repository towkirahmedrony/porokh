/**
 * Tiny in-memory ring buffer of recent request latency and errors.
 *
 * Deliberately contains no payloads, no tokens and no query strings — only the
 * method, sanitized path, status/code and duration. It is meant for basic
 * diagnostics (shown in a support/debug view or dumped to the console in dev),
 * not for analytics.
 */
export interface RequestLogEntry {
  at: number;
  method: string;
  path: string;
  status?: number;
  code?: string;
  durationMs: number;
  ok: boolean;
}

const MAX_ENTRIES = 50;
const entries: RequestLogEntry[] = [];

export const recordRequest = (entry: RequestLogEntry): void => {
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();

  if (typeof import.meta !== 'undefined' && import.meta.env?.DEV) {
    const status = entry.status ? ` status=${entry.status}` : '';
    const code = entry.code ? ` code=${entry.code}` : '';
    if (!entry.ok || entry.durationMs > 2000) {
      console.warn(
        `[req] ${entry.method} ${entry.path}${status}${code} ${entry.durationMs}ms`
      );
    }
  }
};

export const getRecentRequests = (): RequestLogEntry[] => entries.slice();
