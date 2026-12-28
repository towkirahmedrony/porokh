import { buildApiUrl } from '@/shared/lib/apiConfig';

export type EmailCodePurpose = 'signup_verify' | 'password_reset';

export type EmailCodeSession = {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in?: number;
  token_type?: string;
};

export class EmailCodeError extends Error {
  code: string;
  status: number;
  retryAfter?: number;

  constructor(status: number, code: string, retryAfter?: number) {
    super(code);
    this.name = 'EmailCodeError';
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

async function postJson(path: string, body: Record<string, unknown>): Promise<any> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new EmailCodeError(0, 'NETWORK_ERROR');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : 'REQUEST_FAILED';
    throw new EmailCodeError(
      response.status,
      code,
      typeof payload?.retry_after === 'number' ? payload.retry_after : undefined
    );
  }
  return payload ?? {};
}

export function normalizeEmailCodeInput(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}

export async function requestEmailCode(
  email: string,
  purpose: EmailCodePurpose
): Promise<{ expiresIn: number; resendAfter: number }> {
  const payload = await postJson('/auth/email-code/request', {
    email: email.trim().toLowerCase(),
    purpose,
  });
  return {
    expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : 600,
    resendAfter: typeof payload.resend_after === 'number' ? payload.resend_after : 60,
  };
}

export async function verifyEmailCode(
  email: string,
  purpose: EmailCodePurpose,
  code: string
): Promise<{ resetToken?: string; session?: EmailCodeSession | null }> {
  const payload = await postJson('/auth/email-code/verify', {
    email: email.trim().toLowerCase(),
    purpose,
    code: code.trim(),
  });
  return {
    resetToken: typeof payload.reset_token === 'string' ? payload.reset_token : undefined,
    session: payload.session ?? null,
  };
}

export async function resetPasswordWithToken(
  resetToken: string,
  password: string
): Promise<EmailCodeSession> {
  const payload = await postJson('/auth/password/reset', {
    reset_token: resetToken,
    password,
  });
  const session = payload.session;
  if (
    !session ||
    typeof session.access_token !== 'string' ||
    typeof session.refresh_token !== 'string' ||
    !session.access_token ||
    !session.refresh_token
  ) {
    throw new EmailCodeError(500, 'SESSION_UNAVAILABLE');
  }
  return session as EmailCodeSession;
}
