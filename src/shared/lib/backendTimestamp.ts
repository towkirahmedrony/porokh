import {
  LOCALE_BY_LANGUAGE,
  localizeDigits,
  type AppLanguage,
} from '@/shared/i18n/messages';

/**
 * Matches a trailing timezone designator: `Z`, `+06:00`, `-0500` or `+06`.
 */
const HAS_TIMEZONE = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i;

/**
 * Parses a timestamp coming from Postgres/Supabase.
 *
 * The backend serialises `timestamptz` with an explicit offset
 * (`2026-12-03T05:34:28.581+00:00`) but some rows arrive without one. Appending
 * `Z` unconditionally (the old behaviour) turned `...+00:00` into
 * `...+00:00Z`, an invalid date, which is why screens showed "Invalid Date".
 */
export const parseBackendTimestamp = (
  value: string | null | undefined
): Date | null => {
  if (!value) return null;

  const raw = value.trim();
  if (!raw) return null;

  // Only assume UTC when the payload has no offset of its own.
  const candidates = HAS_TIMEZONE.test(raw) ? [raw] : [`${raw}Z`, raw];

  for (const candidate of candidates) {
    const date = new Date(candidate);
    if (!Number.isNaN(date.getTime())) return date;
  }

  return null;
};

/** Locale-aware timestamp text; an unparseable value renders as an empty string. */
export const formatTimestamp = (
  value: string | null | undefined,
  language: AppLanguage,
  options: Intl.DateTimeFormatOptions
): string => {
  const date = parseBackendTimestamp(value);
  if (!date) return '';

  return localizeDigits(
    date.toLocaleString(LOCALE_BY_LANGUAGE[language], options),
    language
  );
};

/** "10:15 AM, 3 Dec" — compact form used in notification and notice rows. */
export const formatShortTimestamp = (
  value: string | null | undefined,
  language: AppLanguage
): string => {
  const date = parseBackendTimestamp(value);
  if (!date) return '';

  const locale = LOCALE_BY_LANGUAGE[language];
  const time = date.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
  });
  const day = date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });

  return localizeDigits(`${time}, ${day}`, language);
};
