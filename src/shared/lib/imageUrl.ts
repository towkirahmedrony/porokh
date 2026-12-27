/**
 * Remote image URLs, served at the size they are displayed at.
 *
 * Question images come from Cloudinary, which serves the original upload unless
 * a transformation is in the URL. A 2000px scan for a 360px card is roughly a
 * megabyte of mobile data per question. This helper inserts a delivery
 * transformation without changing the asset: `f_auto` (WebP/AVIF where
 * supported), `q_auto` (quality that matches the content) and a width cap.
 *
 * Anything that is not a Cloudinary upload URL is returned unchanged, so local
 * `/logos/...` files and other hosts behave exactly as before.
 */

const CLOUDINARY_UPLOAD_MARKER = '/image/upload/';

/** Default cap for an image inside a question card. */
export const QUESTION_IMAGE_WIDTH = 720;

export interface OptimizeImageOptions {
  /** Maximum rendered width in CSS pixels (multiplied by DPR when useful). */
  width?: number;
  /** Device pixel ratio applied to `width`; capped at 2 to bound the size. */
  dpr?: number;
}

export const optimizeImageUrl = (
  url: string | null | undefined,
  options: OptimizeImageOptions = {}
): string => {
  const value = (url ?? '').trim();
  if (!value) return '';

  if (!/^https?:\/\/res\.cloudinary\.com\//i.test(value)) return value;
  if (!value.includes(CLOUDINARY_UPLOAD_MARKER)) return value;
  // Already transformed (has a /c_ or /w_ style segment right after upload).
  if (/\/image\/upload\/[^/]*(?:\b(?:c|w|q|f)_[a-z0-9]+)/i.test(value)) return value;

  const width = Math.round(
    Math.max(64, Math.min(1600, (options.width ?? QUESTION_IMAGE_WIDTH) * Math.min(2, options.dpr ?? 1)))
  );

  const [head, ...tail] = value.split(CLOUDINARY_UPLOAD_MARKER);
  const rest = tail.join(CLOUDINARY_UPLOAD_MARKER);
  if (!rest) return value;

  return `${head}${CLOUDINARY_UPLOAD_MARKER}f_auto,q_auto,w_${width}/${rest}`;
};

/** Convenience alias used by question renderers. */
export const optimizeQuestionImage = (url: string | null | undefined): string =>
  optimizeImageUrl(url, { width: QUESTION_IMAGE_WIDTH });
