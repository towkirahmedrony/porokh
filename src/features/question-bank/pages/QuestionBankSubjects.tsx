import { useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, RefreshCw } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { useStage } from '@/features/stage/hooks/useStage';
import { resolveBankMode } from '../utils/bankMode';
import { HubRow, HubRowList } from '../components/hub/HubRow';
import { HubSection } from '../components/hub/HubSection';
import { useQuestionBankHub } from '../hooks/useQuestionBankHub';
import { fetchQuestionBankFacets } from '../services/questionBankLevelService';
import {
  DEFAULT_QUESTION_BANK_FILTERS,
  type QuestionBankFacetOption,
  type QuestionBankFilterState,
  type QuestionBankTrack,
} from '../types/questionBank';

/**
 * Subject → chapter → topic, ending in the question list.
 *
 * The levels are driven by one facet read, so a count on this screen is the
 * number of questions the list shows after tapping it — the facet RPC and the
 * list share the same rows and the same filters.
 */

const TRACKS: QuestionBankTrack[] = ['varsity', 'medical', 'engineering'];

const byParent = (
  rows: QuestionBankFacetOption[],
  parentId: string
): QuestionBankFacetOption[] =>
  rows.filter((row) => row.parentId === null || row.parentId === parentId);

export default function QuestionBankSubjects() {
  const { subjectId = '', chapterId = '' } = useParams<{
    subjectId?: string;
    chapterId?: string;
  }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { stage, goal, status: stageStatus } = useStage();

  const bankMode = resolveBankMode({ stage, goal, status: stageStatus });
  const requestedLevel =
    searchParams.get('level') === 'admission' ? 'admission' : 'hsc';
  const level: 'hsc' | 'admission' =
    bankMode.mode === 'admission' ? 'admission' : requestedLevel;

  const requestedTrack = searchParams.get('track');
  const track: QuestionBankTrack | '' =
    level === 'admission' &&
    TRACKS.includes(requestedTrack as QuestionBankTrack)
      ? (requestedTrack as QuestionBankTrack)
      : '';

  // Same preset the list is opened with, so the facet counts describe that list.
  const filters = useMemo<QuestionBankFilterState>(
    () => ({
      ...DEFAULT_QUESTION_BANK_FILTERS,
      level,
      track,
      allTracks: level === 'admission',
      subjectId,
      chapterId,
    }),
    [chapterId, level, subjectId, track]
  );

  const facetsQuery = useQuery({
    queryKey: ['question-bank', 'facets', filters],
    queryFn: () => fetchQuestionBankFacets(filters),
    staleTime: 1000 * 60 * 2,
  });

  const facets = facetsQuery.data;
  const subjects = facets?.subject ?? [];
  const chapters = subjectId ? byParent(facets?.chapter ?? [], subjectId) : [];
  const topics = chapterId ? byParent(facets?.topic ?? [], chapterId) : [];
  const hub = useQuestionBankHub(level);

  const hubSubjectRows = hub.payload.sections.flatMap((section) => {
    if (section.kind === 'hsc_subjects') return section.rows;
    if (section.kind === 'track') return section.subjects;
    return [];
  });

  const subjectLabel =
    subjects.find((row) => row.id === subjectId)?.labelBn ??
    hubSubjectRows.find((row) => row.id === subjectId)?.labelBn ??
    t('questionBank.unknownSubject');

  const chapterLabel =
    chapters.find((row) => row.id === chapterId)?.labelBn ??
    t('questionBank.chapter');

  const levelQuery = new URLSearchParams({ level });
  if (track) levelQuery.set('track', track);

  const listHref = (extra: Record<string, string>): string => {
    const search = new URLSearchParams({ level, view: 'list' });
    if (level === 'admission') search.set('allTracks', '1');
    if (track) search.set('track', track);
    for (const [key, value] of Object.entries(extra)) {
      if (value) search.set(key, value);
    }
    return `/question-bank/list?${search.toString()}`;
  };

  const subjectHref = (id: string): string =>
    `/question-bank/subjects/${encodeURIComponent(id)}?${levelQuery.toString()}`;

  const chapterHref = (id: string): string =>
    `/question-bank/subjects/${encodeURIComponent(subjectId)}/${encodeURIComponent(id)}?${levelQuery.toString()}`;

  const fallbackHref = chapterId
    ? subjectHref(subjectId)
    : subjectId
      ? `/question-bank/subjects?${levelQuery.toString()}`
      : `/question-bank?tab=subjects${level === 'admission' ? '&mode=admission' : ''}`;

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(fallbackHref);
  };

  const title = chapterId
    ? chapterLabel
    : subjectId
      ? subjectLabel
      : t('questionBank.tab.subjects');

  return (
    <div className="min-h-full bg-app pb-24">
      <div className="mx-auto max-w-2xl px-4 pt-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('questionBank.hub.back')}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>
          <h1 className="min-w-0 truncate text-[17px] font-extrabold text-text-primary">
            {title}
          </h1>
        </div>

        {facetsQuery.isError ? (
          <div
            role="alert"
            className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center"
          >
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.loadError')}
            </p>
            <button
              type="button"
              onClick={() => void facetsQuery.refetch()}
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('questionBank.tryAgain')}
            </button>
          </div>
        ) : facetsQuery.isPending ? (
          <div className="mt-3 space-y-2" role="status" aria-live="polite">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={`question-bank-subject-skeleton-${index}`}
                className="h-[52px] animate-pulse rounded-2xl border border-card-border bg-card-bg"
              />
            ))}
          </div>
        ) : (
          <div className="mt-3 space-y-5">
            {!subjectId && (
              <HubSection
                title={t('questionBank.tab.subjects')}
                meta={t('questionBank.hub.subjectMeta', {
                  count: localizeDigits(subjects.length, language),
                })}
              >
                {subjects.length === 0 ? (
                  <EmptyLevel />
                ) : (
                  <HubRowList>
                    {subjects.map((subject) => (
                      <HubRow
                        key={subject.id}
                        label={subject.labelBn ?? subject.id}
                        count={subject.count}
                        href={subjectHref(subject.id)}
                      />
                    ))}
                  </HubRowList>
                )}
              </HubSection>
            )}

            {subjectId && !chapterId && (
              <>
                <HubRowList className="border-primary/25 bg-primary/[0.04]">
                  <HubRow
                    label={t('questionBank.browse.subjectQuestions')}
                    href={listHref({ subject: subjectId })}
                  />
                </HubRowList>

                <HubSection
                  title={t('questionBank.browse.chapters')}
                  meta={t('questionBank.hub.questionMeta', {
                    count: localizeDigits(
                      chapters.reduce((sum, chapter) => sum + chapter.count, 0),
                      language
                    ),
                  })}
                >
                  {chapters.length === 0 ? (
                    <EmptyLevel />
                  ) : (
                    <HubRowList>
                      {chapters.map((chapter) => (
                        <HubRow
                          key={chapter.id}
                          label={chapter.labelBn ?? chapter.id}
                          count={chapter.count}
                          href={chapterHref(chapter.id)}
                        />
                      ))}
                    </HubRowList>
                  )}
                </HubSection>
              </>
            )}

            {subjectId && chapterId && (
              <>
                <HubRowList className="border-primary/25 bg-primary/[0.04]">
                  <HubRow
                    label={t('questionBank.browse.chapterQuestions')}
                    href={listHref({ subject: subjectId, chapter: chapterId })}
                  />
                </HubRowList>

                <HubSection
                  title={t('questionBank.browse.topics')}
                  meta={t('questionBank.hub.questionMeta', {
                    count: localizeDigits(
                      topics.reduce((sum, topic) => sum + topic.count, 0),
                      language
                    ),
                  })}
                >
                  {topics.length === 0 ? (
                    <EmptyLevel />
                  ) : (
                    <HubRowList>
                      {topics.map((topic) => (
                        <HubRow
                          key={topic.id}
                          label={topic.labelBn ?? topic.id}
                          count={topic.count}
                          href={listHref({
                            subject: subjectId,
                            chapter: chapterId,
                            topic: topic.id,
                          })}
                        />
                      ))}
                    </HubRowList>
                  )}
                </HubSection>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function EmptyLevel() {
  const { t } = useLanguage();

  return (
    <div className="rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center">
      <p className="text-[12.5px] font-semibold text-text-primary">
        {t('questionBank.empty')}
      </p>
      <p className="mt-1 text-[11.5px] leading-relaxed text-text-secondary">
        {t('questionBank.hub.emptyBody')}
      </p>
    </div>
  );
}
