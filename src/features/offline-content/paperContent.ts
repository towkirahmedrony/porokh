import {
  fetchContentPaper,
  type ContentPaperPayload,
} from '@/features/question-bank/services/r2ContentService';

/**
 * Where one paper's offline payload comes from.
 *
 * The public static content cache (R2 through the `porokh-content` Worker) is
 * the only source. It holds one immutable JSON file per published, free,
 * non-live paper, the same file the question bank reads online, so a download
 * is a handful of cache reads and never a question-bank query on the database —
 * which is what made a unit download time out.
 *
 * A paper that is not in the cache is not downloadable: the publisher writes it
 * on publish, edit and unpublish, and `POST /content/static-cache/sync` repairs
 * the manifest if the Worker was unreachable at the time.
 */

const logFailure = (what: string, error: unknown): void => {
  // Kept in the console on purpose: a failed download must be diagnosable from
  // the device alone, not only from a database log.
  console.error(`[offline-download] ${what}`, error);
};

/**
 * Why a payload cannot be stored as a downloaded paper.
 *
 * A question whose text is missing is either premium-redacted or part of a
 * stimulus the payload does not carry. Storing either would mark the paper as
 * downloaded while the student would find an empty question offline.
 */
export const findIncompleteQuestion = (
  payload: ContentPaperPayload
): 'LOCKED_QUESTION' | 'MISSING_STIMULUS' | null => {
  for (const question of (payload.questions ?? []) as any[]) {
    const body = question?.body ?? {};
    const text = String(body.text_bn ?? body.text_en ?? '').trim();
    const hasImage = Boolean(body.image_url);
    const options = (question?.options ?? []) as any[];

    if (!text && !hasImage && options.length === 0) return 'LOCKED_QUESTION';

    // A question that belongs to a stimulus needs the stimulus itself: the
    // offline paper cannot fetch it later.
    const comprehensionId = question?.comprehension_id ?? question?.comprehension?.id;
    const comprehensionBody = String(
      question?.comprehension?.body_text ??
        question?.comprehension?.body ??
        ''
    ).trim();
    if (comprehensionId && !comprehensionBody) return 'MISSING_STIMULUS';
  }
  return null;
};

/** The published file for one paper, or null when it is not in the cache. */
export const fetchPaperPayload = async (
  paperId: string
): Promise<ContentPaperPayload | null> => {
  if (!paperId) return null;

  try {
    const cached = await fetchContentPaper(paperId, { force: true });
    return cached && cached.questions?.length ? cached : null;
  } catch (error) {
    logFailure(`static content read failed for ${paperId}`, error);
    return null;
  }
};
