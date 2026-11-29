import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { useStage } from '@/features/stage/hooks/useStage';
import { resolveBankMode } from '../utils/bankMode';
import { useBankTaxonomy } from '../hooks/useBankTaxonomy';
import { fetchQuestionBankFacets } from '../services/questionBankLevelService';
import { openedListCount } from '../utils/subjectCounts';
import {
  bankHomeHref,
  bankSubjectChapterHref,
  bankSubjectHref,
  bankSubjectReadHref,
} from '../utils/bankRoutes';
import {
  DEFAULT_QUESTION_BANK_FILTERS,
  type QuestionBankFacetOption,
  type QuestionBankFilterState,
} from '../types/questionBank';

/**
 * Subject → chapter → topic, ending in the read view.
 *
 * Every level is one row per next step, with the number of questions behind it
 * taken from the bank's facet read — the same count the read screen's list will
 * produce. No exam starts here: exams belong to past papers, and revision is
 * reading.
 */
export default function QuestionBankSubject() {
  const { subjectId = '', chapterId = '' } = useParams<{
    subjectId: string;
    chapterId: string;
  }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { stage, goal, status: stageStatus } = useStage();

  const bankMode = resolveBankMode({ stage, goal, status: stageStatus });
  const level = bankMode.mode === 'admission' ? 'admission' : 'hsc';

  const { subjects, chapters, isLoading, isError } = useBankTaxonomy();

  const subject = subjects.find((item) => item.id === subjectId) ?? null;
  const chapter = chapters.find((item) => item.id === chapterId) ?? null;

  const filters = useMemo<QuestionBankFilterState>(
    () => ({
      ...DEFAULT_QUESTION_BANK_FILTERS,
      level,
      allTracks: true,
      subjectId,
      chapterId,
      listView: true,
    }),
    [level, subjectId, chapterId]
  );

  const facetsQuery = useQuery({
    queryKey: ['question-bank', 'facets', filters],
    queryFn: () => fetchQuestionBankFacets(filters),
    enabled: Boolean(subjectId) && bankMode.mode !== 'neutral',
    staleTime: 1000 * 60 * 2,
  });

  const localize = (value: number) => localizeDigits(String(value), language);
  const label = (option: { labelBn: string | null; labelEn: string | null; id: string }) =>
    language === 'en'
      ? option.labelEn || option.labelBn || option.id
      : option.labelBn || option.labelEn || option.id;

  const chapterOptions = (facetsQuery.data?.chapter ?? [])
    .filter((option) => !option.parentId || option.parentId === subjectId)
    .sort((a, b) => (a.labelBn ?? '').localeCompare(b.labelBn ?? '', 'bn'));

  const topicOptions = (facetsQuery.data?.topic ?? [])
    .filter((option) => !chapterId || option.parentId === chapterId)
    .sort((a, b) => (a.labelBn ?? '').localeCompare(b.labelBn ?? '', 'bn'));

  const chapterRows = chapterId
    ? topicOptions
    : chapterOptions;

  const openedTotal = openedListCount(
    facetsQuery.data,
    subjectId,
    chapterId,
    chapterRows.reduce((sum, option) => sum + option.count, 0)
  );

  const isLoadingView = isLoading || (facetsQuery.isLoading && bankMode.mode !== 'neutral');

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(chapterId ? bankSubjectHref(subjectId) : bankHomeHref);
  };

  const heading = chapter
    ? language === 'en'
      ? chapter.name_en || chapter.name_bn
      : chapter.name_bn
    : subject
      ? language === 'en'
        ? subject.name_en || subject.name_bn
        : subject.name_bn
      : t('questionBank.hub.subjectsTitle');

  const subline = chapter
    ? subject
      ? language === 'en'
        ? subject.name_en || subject.name_bn
        : subject.name_bn
      : ''
    : t('questionBank.hub.subjectsSubtitle');

  return (
    <div className="min-h-full bg-app pb-24">
      <div className="mx-auto w-full max-w-3xl px-3 pt-1">
        <div className="flex items-start gap-1">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('questionBank.hub.back')}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1 py-1.5">
            <h1 className="truncate font-bengali text-[16px] font-extrabold text-text-primary">
              {heading}
            </h1>
            {subline ? (
              <p className="truncate text-[11px] font-semibold text-text-secondary">
                {subline}
              </p>
            ) : null}
          </div>
        </div>

        {isError ? (
          <div role="alert" className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center">
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.loadError')}
            </p>
          </div>
        ) : isLoadingView ? (
          <div className="mt-3 space-y-2" role="status">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-[58px] animate-pulse rounded-2xl bg-surface" />
            ))}
          </div>
        ) : chapterRows.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-10 text-center">
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.emptyTitle')}
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
              {t('questionBank.hub.emptyBody')}
            </p>
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            <ReadRow
              href={bankSubjectReadHref(subjectId, {
                chapterId: chapterId || undefined,
              })}
              title={
                chapterId
                  ? t('questionBank.browse.chapterQuestions')
                  : t('questionBank.browse.subjectQuestions')
              }
              meta={t('questionBank.hub.questionMeta', {
                count: localize(openedTotal),
              })}
              emphasis
            />

            {chapterRows.map((option: QuestionBankFacetOption) => (
              <ReadRow
                key={option.id}
                href={
                  chapterId
                    ? bankSubjectReadHref(subjectId, {
                        chapterId,
                        topicId: option.id,
                      })
                    : bankSubjectChapterHref(subjectId, option.id)
                }
                title={label(option)}
                meta={t('questionBank.hub.questionMeta', {
                  count: localize(option.count),
                })}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ReadRow({
  href,
  title,
  meta,
  emphasis = false,
}: {
  href: string;
  title: string;
  meta: string;
  emphasis?: boolean;
}) {
  return (
    <Link
      to={href}
      className={`!no-underline [text-decoration-line:none!important] flex min-h-[58px] items-center gap-3 rounded-2xl border px-3.5 py-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
        emphasis
          ? 'border-primary/25 bg-primary/[0.06] active:bg-primary/[0.1]'
          : 'border-card-border bg-card-bg active:bg-surface'
      }`}
    >
      <span
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
          emphasis ? 'bg-primary/15 text-primary' : 'bg-surface text-text-secondary'
        }`}
      >
        <Layers className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bengali text-[13.5px] font-bold text-text-primary">
          {title}
        </span>
        <span className="mt-0.5 block text-[11px] font-medium text-text-secondary">
          {meta}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
    </Link>
  );
}
