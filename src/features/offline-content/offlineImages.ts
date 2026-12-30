import type { ContentPaperPayload } from '@/features/question-bank/services/r2ContentService';

/**
 * Question images, kept on the device with the paper.
 *
 * A downloaded paper is only complete if it still looks complete with no
 * connection, so every image a question refers to is fetched once and stored
 * as a data URL inside the payload. A failed image never fails the download —
 * the original URL stays, the count of misses is reported, and the paper is
 * still readable offline for every other question.
 */

/** Images above this size are left as URLs: a paper is not worth a data plan. */
const MAX_IMAGE_BYTES = 1_500_000;
const IMAGE_TIMEOUT_MS = 15_000;

const isRemoteUrl = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\//i.test(value.trim());

const collectUrls = (payload: ContentPaperPayload): string[] => {
  const urls = new Set<string>();
  for (const question of payload.questions ?? []) {
    const body = question?.body as { image_url?: unknown } | undefined;
    if (isRemoteUrl(body?.image_url)) urls.add(body!.image_url.trim());
    const comprehension = question?.comprehension as { image_url?: unknown } | undefined;
    if (isRemoteUrl(comprehension?.image_url)) {
      urls.add(String(comprehension.image_url).trim());
    }
    for (const option of (question?.options ?? []) as Array<{ image_url?: unknown }>) {
      if (isRemoteUrl(option?.image_url)) urls.add(String(option.image_url).trim());
    }
  }
  return Array.from(urls);
};

const toDataUrl = async (url: string): Promise<string | null> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return null;

    const blob = await response.blob();
    if (!blob.size || blob.size > MAX_IMAGE_BYTES) return null;

    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export interface InlineImagesResult {
  payload: ContentPaperPayload;
  /** How many images are now on the device. */
  cached: number;
  /** How many stayed a URL and will not render offline. */
  missed: number;
}

/** Replaces every question image URL with the image itself, when it arrives. */
export const inlinePaperImages = async (
  payload: ContentPaperPayload
): Promise<InlineImagesResult> => {
  const urls = collectUrls(payload);
  if (urls.length === 0) return { payload, cached: 0, missed: 0 };

  const replacements = new Map<string, string>();
  for (const url of urls) {
    const dataUrl = await toDataUrl(url);
    if (dataUrl) replacements.set(url, dataUrl);
  }

  if (replacements.size === 0) {
    return { payload, cached: 0, missed: urls.length };
  }

  const questions = (payload.questions ?? []).map((question) => {
    const body = question?.body as { image_url?: unknown } | undefined;
    const nextBody =
      isRemoteUrl(body?.image_url) &&
      replacements.has(String(body!.image_url).trim())
        ? { ...(body as object), image_url: replacements.get(String(body!.image_url).trim()) }
        : question?.body;

    const options = ((question?.options ?? []) as Array<{ image_url?: unknown }>).map(
      (option) =>
        isRemoteUrl(option?.image_url) && replacements.has(String(option.image_url).trim())
          ? { ...option, image_url: replacements.get(String(option.image_url).trim()) }
          : option
    );

    const comprehension = question?.comprehension as { image_url?: unknown } | undefined;
    const nextComprehension =
      isRemoteUrl(comprehension?.image_url) &&
      replacements.has(String(comprehension.image_url).trim())
        ? {
            ...(comprehension as object),
            image_url: replacements.get(String(comprehension!.image_url).trim()),
          }
        : question?.comprehension;

    return { ...question, body: nextBody, options, comprehension: nextComprehension };
  });

  return {
    payload: { ...payload, questions },
    cached: replacements.size,
    missed: urls.length - replacements.size,
  };
};
