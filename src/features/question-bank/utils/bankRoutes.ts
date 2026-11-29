/**
 * The question bank's drill-down URLs.
 *
 * One place builds them so a tile, a list row and a redirect can never disagree
 * about the shape of a route. Old `/question-bank/university/:id` and
 * `/question-bank/subjects/...` links are redirected to these paths, not the
 * other way round.
 */

const enc = (value: string) => encodeURIComponent(value);

export const bankHomeHref = '/question-bank';

export const bankInstitutionHref = (institutionId: string): string =>
  `/question-bank/institution/${enc(institutionId)}`;

export const bankUnitHref = (unitId: string): string =>
  `/question-bank/unit/${enc(unitId)}`;

export const bankPaperHref = (paperId: string): string =>
  `/question-bank/paper/${enc(paperId)}`;

export const bankPaperReadHref = (paperId: string): string =>
  `/question-bank/read/${enc(paperId)}`;

export const bankSubjectHref = (subjectId: string): string =>
  `/question-bank/subject/${enc(subjectId)}`;

export const bankSubjectChapterHref = (
  subjectId: string,
  chapterId: string
): string => `/question-bank/subject/${enc(subjectId)}/chapter/${enc(chapterId)}`;

export const bankSubjectReadHref = (
  subjectId: string,
  options?: { chapterId?: string; topicId?: string }
): string => {
  const base = options?.chapterId
    ? bankSubjectChapterHref(subjectId, options.chapterId)
    : bankSubjectHref(subjectId);
  const query = options?.topicId
    ? `?topic=${encodeURIComponent(options.topicId)}`
    : '';
  return `${base}/read${query}`;
};
