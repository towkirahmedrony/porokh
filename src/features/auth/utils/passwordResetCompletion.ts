export type PasswordResetSessionTokens = {
  access_token: string;
  refresh_token: string;
};

type ResetAuth = {
  setSession: (tokens: { access_token: string; refresh_token: string }) => Promise<{
    data?: {
      session?: {
        access_token?: string;
        user?: { id?: string } | null;
      } | null;
    } | null;
    error?: unknown;
  }>;
};

export function hasValidResetSessionTokens(
  value: unknown
): value is PasswordResetSessionTokens {
  if (!value || typeof value !== 'object') return false;
  const tokens = value as Partial<PasswordResetSessionTokens>;
  return (
    typeof tokens.access_token === 'string' &&
    tokens.access_token.length > 0 &&
    typeof tokens.refresh_token === 'string' &&
    tokens.refresh_token.length > 0
  );
}

/**
 * Applies the session issued by the backend after a successful password reset.
 * Tokens stay in the Supabase session store; they are never placed in a URL and
 * this path deliberately never calls signOut.
 */
export async function completePasswordResetSignIn(
  tokens: unknown,
  auth: ResetAuth
): Promise<void> {
  if (!hasValidResetSessionTokens(tokens)) {
    throw new Error('Missing authenticated recovery session');
  }

  const { data, error } = await auth.setSession({
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token,
  });

  if (error || !data?.session?.access_token || !data.session.user?.id) {
    throw new Error('Could not establish authenticated recovery session');
  }
}

export async function completePasswordReset({
  resetToken,
  password,
  resetPassword,
  auth,
}: {
  resetToken: string;
  password: string;
  resetPassword: (resetToken: string, password: string) => Promise<unknown>;
  auth: ResetAuth;
}): Promise<PasswordResetSessionTokens> {
  const session = await resetPassword(resetToken, password);
  await completePasswordResetSignIn(session, auth);
  return session as PasswordResetSessionTokens;
}
