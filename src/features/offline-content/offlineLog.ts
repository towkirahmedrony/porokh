import { currentBuild } from '@/features/app-update/buildInfo';

/**
 * The text behind the "Copy log" button on an offline failure.
 *
 * It carries the four things needed to diagnose a device report — which build,
 * which paper, which step, and the real error — and nothing else: no access
 * token, no user id, no email, no URL with credentials in it.
 */

export interface OfflineLogInput {
  /** What was being done: `fetch`, `validate`, `images`, `storage`, `open`… */
  step: string;
  paperId?: string | null;
  error?: unknown;
  /** Test seam; the running build is used when this is absent. */
  buildId?: string;
}

const MAX_ERROR_LENGTH = 500;

const describeError = (error: unknown): string => {
  if (error === null || error === undefined) return 'unknown';
  if (typeof error === 'string') return error.slice(0, MAX_ERROR_LENGTH);
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    const message = error.message || error.name;
    return `${typeof code === 'string' || typeof code === 'number' ? `${code} ` : ''}${message}`.slice(
      0,
      MAX_ERROR_LENGTH
    );
  }
  try {
    return JSON.stringify(error).slice(0, MAX_ERROR_LENGTH);
  } catch {
    return String(error).slice(0, MAX_ERROR_LENGTH);
  }
};

export const buildOfflineLog = (input: OfflineLogInput): string => {
  let buildId = input.buildId;
  if (buildId === undefined) {
    try {
      buildId = currentBuild().buildId;
    } catch {
      buildId = 'unknown';
    }
  }

  return [
    'porokh offline log',
    `build: ${buildId || 'unknown'}`,
    `paper: ${input.paperId || '-'}`,
    `step: ${input.step || 'unknown'}`,
    `error: ${describeError(input.error)}`,
  ].join('\n');
};
