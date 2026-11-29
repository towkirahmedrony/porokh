import type { QuestionBankFacets } from '../types/questionBank';

/**
 * The number on the row that opens a subject's or a chapter's whole list.
 *
 * It must equal what the read list will show, which is the facet count for the
 * level being opened. Summing the rows underneath is the tempting shortcut and
 * it is wrong twice over: the facet read drops rows for questions with no
 * chapter or no topic, and such a question is still in the list.
 */
export const openedListCount = (
  facets: QuestionBankFacets | undefined,
  subjectId: string,
  chapterId: string,
  rowTotal: number
): number => {
  const opened = chapterId
    ? facets?.chapter.find((option) => option.id === chapterId)
    : facets?.subject.find((option) => option.id === subjectId);

  return opened?.count ?? rowTotal;
};
