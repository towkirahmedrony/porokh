import { getPublicOrigin } from '@/shared/lib/publicOrigin';

export const REFERRAL_REGISTER_PATH = '/register';

/** Canonical referral link shared by Copy Link and the native share sheet. */
export const buildReferralUrl = (
  code: string,
  origin: string = getPublicOrigin()
): string => {
  const base = origin.trim().replace(/\/+$/, '');
  const trimmedCode = code.trim();
  return `${base}${REFERRAL_REGISTER_PATH}?ref=${encodeURIComponent(trimmedCode)}`;
};
