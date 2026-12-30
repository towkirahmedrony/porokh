import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, RefreshCw, SlidersHorizontal } from 'lucide-react';
import toast from 'react-hot-toast';

import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { Skeleton } from '@/shared/components/ui/Skeleton';
import { FloatingAnswerButton } from '@/shared/components/filters/FloatingAnswerButton';
import ReportModal, {
  type QuestionMetaData,
  type ReportPayload,
} from '@/shared/components/feedback/ReportModal';
import { apiClient } from '@/shared/lib/apiClient';
import { useContentProtection } from '@/shared/hooks/useContentProtection';
import { useStage } from '@/features/stage/hooks/useStage';
import { buildQuestionReportData } from '@/features/exam/utils/questionReport';
import {
  useDownloadedPaper,
  useDownloadedPaperReader,
} from '@/features/offline-content/downloadedPaper';
import OfflineFailureLog from '@/features/offline-content/components/OfflineFailureLog';

import QuestionCard from '../components/QuestionCard';
import { BankReadFilters } from '../components/BankReadFilters';
import { resolveBankMode } from '../utils/bankMode';
import { INITIAL_REVEAL_STATE, revealReducer } from '../utils/answerVisibility';
import {
  questionBankSessionKey,
  readQuestionBankSession,
  writeQuestionBankSession,
} from '../utils/questionBankSession';
import { useBankReader, type BankReadScope } from '../hooks/useBankReader';
import { buildNumberedSections, orderByPaperSequence } from '../utils/questionSections';
import { useBankTaxonomy } from '../hooks/useBankTaxonomy';
import { usePastPaperCatalog } from '../hooks/usePastPaperCatalog';
import { findPastPaper } from '../services/questionBankPastPaperService';
import { useQuestionBankFacets } from '../hooks/useQuestionBankFacets';
import {
  DEFAULT_QUESTION_BANK_FILTERS,
  type QuestionBankFilterState,
  type QuestionBankQuestion,
} from '../types/questionBank';

/**
 * Reading a paper, or reading a subject.
 *
 * Both are the same screen because both are the same act: questions with their
 * answers hidden, grouping by subject, one eye to reveal everything and one tap
 * to reveal one question. A paper arrives from the paper list; a subject arrives
 * from the subject drill-down, where the header's filter icon narrows the list
 * by year, university, unit, chapter or topic instead of a row of chips.
 *
 * A paper is a closed set, so it is fetched whole and rendered in one list,
 * with off-screen cards skipped by the browser. A subject can hold thousands of
 * questions, so it keeps paging and appends the next page as the reader nears
 * the end.
 */

type ReadMode = 'paper' | 'subject';

const getScrollParent = (element: HTMLElement | null): HTMLElement | null => {
  let node = element?.parentElement ?? null;
  while (node) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
};

const optionText = (question: QuestionBankQuestion, index: number) =>
  question.options[index]?.text_bn ??
  question.options[index]?.text_en ??
  '';

const toReportQuestion = (question: QuestionBankQuestion) => ({
  id: question.id,
  body: question.body,
  image_url: question.body.image_url ?? null,
  options: question.options.map((option, index) => ({
    id: String(option.id),
    text_bn: option.text_bn ?? optionText(question, index),
    text_en: option.text_en ?? null,
  })),
});

export default function QuestionBankRead({ mode }: { mode: ReadMode }) {
  const { paperId = '', subjectId = '', chapterId = '' } = useParams<{
    paperId: string;
    subjectId: string;
    chapterId: string;
  }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t, language } = useLanguage();

  const { catalog } = usePastPaperCatalog();
  const { stage, goal, status: stageStatus } = useStage();
  const bankMode = resolveBankMode({ stage, goal, status: stageStatus });

  const paperEntry = mode === 'paper' ? findPastPaper(catalog, paperId) : null;
  const paper = paperEntry?.paper ?? null;

  // A downloaded paper is read from the device, with no request at all — the
  // same screen, the same cards, the same reveal.
  const downloaded = useDownloadedPaper(mode === 'paper' ? paperId : undefined);
  const localPending = mode === 'paper' && downloaded.isLoading;
  const localPaper = mode === 'paper' && Boolean(downloaded.record);
  const isLocalPaper = localPaper || localPending;

  const { subjects, chapters, topics, institutions, isLoading: taxonomyLoading } =
    useBankTaxonomy(!isLocalPaper);

  // One cached read of the taxonomy supplies every card's compact label, so no
  // card performs its own institution lookup.
  const institutionShortNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const institution of institutions) {
      if (institution.short_name_bn) {
        map[institution.id] = institution.short_name_bn;
      }
    }
    return map;
  }, [institutions]);

  const subject = subjects.find((item) => item.id === subjectId) ?? null;
  // The path names the chapter the student drilled into; the filter sheet can
  // narrow it further without moving to another route, so both count.
  const effectiveChapterId = searchParams.get('chapter') || chapterId;
  const chapter = chapters.find((item) => item.id === effectiveChapterId) ?? null;
  const topicId = searchParams.get('topic') ?? '';

  const level: QuestionBankFilterState['level'] =
    bankMode.mode === 'admission' ? 'admission' : 'hsc';
  const readEnabled =
    mode === 'paper' ? Boolean(paperId) : bankMode.mode !== 'neutral';

  const scope = useMemo<BankReadScope>(
    () =>
      mode === 'paper'
        ? {
            level: 'admission' as const,
            allTracks: true,
            examId: paperId,
          }
        : {
            level,
            allTracks: true,
            subjectId,
            chapterId: effectiveChapterId,
            topicId,
            universityId: searchParams.get('university') ?? '',
            admissionUnitId: searchParams.get('unit') ?? '',
            year: searchParams.get('year') ?? '',
          },
    [mode, paperId, level, subjectId, effectiveChapterId, topicId, searchParams]
  );

  const networkReader = useBankReader(scope, readEnabled && !isLocalPaper, {
    fetchAll: mode === 'paper',
  });
  const localReader = useDownloadedPaperReader(
    downloaded.record,
    localPending
  );
  const reader = isLocalPaper ? localReader : networkReader;

  const filters = useMemo<QuestionBankFilterState>(
    () => ({
      ...DEFAULT_QUESTION_BANK_FILTERS,
      level,
      allTracks: true,
      subjectId,
      chapterId: effectiveChapterId,
      topicId,
      universityId: searchParams.get('university') ?? '',
      admissionUnitId: searchParams.get('unit') ?? '',
      year: searchParams.get('year') ?? '',
      listView: true,
    }),
    [level, subjectId, effectiveChapterId, topicId, searchParams]
  );

  const facetsQuery = useQuestionBankFacets(filters, {
    enabled: mode === 'subject' && readEnabled,
  });

  // Questions and revealed answers are the product: they are not selectable or
  // copyable while they are on screen. Form fields in the filter sheet stay
  // usable (see src/shared/lib/contentProtection.ts).
  useContentProtection(readEnabled);

  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [revealState, dispatchReveal] = useReducer(revealReducer, INITIAL_REVEAL_STATE);
  const [reportQuestion, setReportQuestion] = useState<QuestionMetaData | null>(null);

  const pageRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const restoredKeyRef = useRef('');
  const sessionKey = questionBankSessionKey(location.pathname, location.search);

  const reportMutation = useMutation({
    mutationFn: async (payload: ReportPayload) => {
      const response = await apiClient.post('/reports', payload);
      return response.data;
    },
    onSuccess: () => toast.success(t('exam.reportSubmitted')),
    onError: () => toast.error(t('exam.reportSubmitFailed')),
  });

  const questions = reader.questions;

  /*
   * What the student sees, in the order they see it: a paper's own sequence
   * first, then subject sections in the order they are first met, then one
   * running number down the screen. A subject, chapter or topic view has no paper
   * sequence, so it keeps the order the reader returned and is numbered by
   * position in the list, which is also what "load more" extends.
   */
  const sections = useMemo(() => {
    const ordered = orderByPaperSequence(questions, reader.paperSequence);

    return buildNumberedSections(ordered, (question) =>
      language === 'en'
        ? question.subjectNameEn || question.subjectNameBn || t('questionBank.read.otherSection')
        : question.subjectNameBn || question.subjectNameEn || t('questionBank.read.otherSection')
    );
  }, [questions, reader.paperSequence, language, t]);

  // A read screen is opened from a list and returned to; keeping the position
  // means coming back to the question that was being read, not to the top.
  useEffect(() => {
    if (reader.isLoading || reader.isError) return;
    if (restoredKeyRef.current === sessionKey) return;

    const stored = readQuestionBankSession(sessionKey);
    const frame = window.requestAnimationFrame(() => {
      restoredKeyRef.current = sessionKey;
      if (!stored) return;
      getScrollParent(pageRef.current)?.scrollTo({ top: stored.scrollY });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [reader.isLoading, reader.isError, sessionKey]);

  // Subject scopes are paginated. The sentinel replaces the button: the next
  // page is requested only when the reader approaches the end of the list.
  useEffect(() => {
    if (mode !== 'subject' || !reader.hasMore) return;
    const node = sentinelRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) reader.loadMore();
      },
      { root: getScrollParent(node), rootMargin: '600px 0px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [mode, reader.hasMore, reader.loadMore]);

  useEffect(() => {
    const container = getScrollParent(pageRef.current);
    if (!container) return;

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        writeQuestionBankSession(sessionKey, { scrollY: container.scrollTop });
      });
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [sessionKey]);

  const handleBack = useCallback(() => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(mode === 'paper' ? '/question-bank' : '/question-bank');
  }, [navigate, mode]);

  const updateFilters = useCallback(
    (patch: Partial<QuestionBankFilterState>) => {
      const next = new URLSearchParams(searchParams);
      const mapping: Array<[keyof QuestionBankFilterState, string]> = [
        ['year', 'year'],
        ['universityId', 'university'],
        ['admissionUnitId', 'unit'],
        ['chapterId', 'chapter'],
        ['topicId', 'topic'],
      ];

      for (const [key, param] of mapping) {
        if (!(key in patch)) continue;
        const value = String(patch[key] ?? '');
        if (value) next.set(param, value);
        else next.delete(param);
      }

      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const resetFilters = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    for (const param of ['year', 'university', 'unit', 'chapter', 'topic']) {
      next.delete(param);
    }
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleReport = useCallback(
    (questionId: string) => {
      const target = questions.find((item) => item.id === questionId);
      if (!target) return;
      setReportQuestion(
        buildQuestionReportData(
          toReportQuestion(target),
          language,
          mode === 'paper' ? paperId : null
        )
      );
    },
    [questions, language, mode, paperId]
  );

  const heading =
    mode === 'paper'
      ? paper?.title ?? ''
      : subject
        ? language === 'en'
          ? subject.name_en || subject.name_bn
          : subject.name_bn
        : '';
  const subline = useMemo(() => {
    if (mode === 'paper') {
      const count = paper?.questionCount ?? reader.total;
      const duration = paper?.durationMin;
      return [
        t('questionBank.read.questionCount', {
          count: localizeDigits(String(count), language),
        }),
        duration
          ? t('questionBank.read.duration', {
              value: localizeDigits(String(duration), language),
            })
          : null,
      ]
        .filter(Boolean)
        .join(' · ');
    }

    const context = [chapter?.name_bn, topicId ? topics.find((item) => item.id === topicId)?.name_bn : null]
      .filter(Boolean)
      .join(' › ');
    return context || t('questionBank.hub.subjectsSubtitle');
  }, [mode, paper, reader.total, chapter, topicId, topics, language, t]);

  const isBlocked =
    mode === 'paper'
      ? !reader.isLoading && catalog.length > 0 && !paper
      : bankMode.mode === 'neutral';

  // A downloaded paper that cannot be opened says why — the real step and
  // error on screen, with the same lines one tap away for a report.
  const downloadedError = mode === 'paper' ? downloaded.error : null;
  const downloadedEmpty =
    mode === 'paper' &&
    Boolean(downloaded.record) &&
    (downloaded.record?.payload.questions?.length ?? 0) === 0;

  if (downloadedError || downloadedEmpty) {
    return (
      <div className="min-h-full bg-app px-4 pb-24 pt-6">
        <div
          role="alert"
          className="mx-auto max-w-3xl rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center"
        >
          <p className="text-[13px] font-semibold text-text-primary">
            {t('offline.openFailed')}
          </p>
          <div className="mx-auto max-w-md text-left">
            <OfflineFailureLog
              step={downloadedError ? 'open' : 'validate'}
              paperId={paperId}
              error={downloadedError ?? 'EMPTY_PAYLOAD'}
              testId="open-failure"
            />
          </div>
          <button
            type="button"
            onClick={handleBack}
            className="mt-4 min-h-11 rounded-xl bg-primary px-6 text-[13px] font-bold text-primary-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {t('questionBank.hub.back')}
          </button>
        </div>
      </div>
    );
  }

  if (isBlocked) {
    return (
      <div className="flex min-h-full flex-col items-center justify-center bg-app px-6 pb-24 text-center">
        <p className="text-[15px] font-bold text-text-primary">
          {t('questionBank.hub.emptyTitle')}
        </p>
        <p className="mt-1 text-[12.5px] leading-6 text-text-secondary">
          {t('questionBank.hub.emptyBody')}
        </p>
        <button
          type="button"
          onClick={() => navigate('/question-bank')}
          className="mt-5 min-h-11 rounded-xl bg-primary px-6 text-[13px] font-bold text-primary-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {t('questionBank.hub.title')}
        </button>
      </div>
    );
  }

  return (
    <div ref={pageRef} className="min-h-full bg-app pb-40 md:pb-32">
      <div className="mx-auto w-full max-w-3xl">
        <header className="px-3 pt-1">
          <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('questionBank.hub.back')}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ArrowLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          {mode === 'subject' ? (
            <button
              type="button"
              onClick={() => setIsFilterOpen(true)}
              aria-label={t('questionBank.filter')}
              className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
            </button>
          ) : null}
          </div>

          <div className="min-w-0 pt-1">
            <h1 className="line-clamp-2 pb-0.5 pt-0.5 font-['Noto_Sans_Bengali'] text-[17px] font-extrabold leading-relaxed text-text-primary">
              {heading || (reader.isLoading ? '' : t('questionBank.hub.emptyTitle'))}
            </h1>
            <p className="mt-0.5 py-0.5 font-bengali text-[11.5px] font-semibold leading-relaxed text-text-secondary">
              {subline}
            </p>
          </div>
        </header>

        {mode === 'subject' && (taxonomyLoading || !subject) && reader.isLoading ? (
          <div className="space-y-3 px-3 pt-3">
            {[0, 1].map((row) => (
              <Skeleton key={row} className="h-56 rounded-[20px]" />
            ))}
          </div>
        ) : reader.isError ? (
          <div
            role="alert"
            className="mx-3 mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center"
          >
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.loadError')}
            </p>
            <button
              type="button"
              onClick={() => void reader.refetch()}
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('questionBank.tryAgain')}
            </button>
          </div>
        ) : reader.isLoading ? (
          <div className="space-y-3 px-3 pt-3" role="status">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-56 rounded-[20px]" />
            ))}
          </div>
        ) : questions.length === 0 ? (
          <div className="mx-3 mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-10 text-center">
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.emptyTitle')}
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
              {t('questionBank.hub.emptyBody')}
            </p>
          </div>
        ) : (
          <div className="space-y-4 px-3 pt-2">
            {sections.map((section) => (
              <section key={section.key} className="space-y-2.5">
                <h2 className="px-1 pt-1 text-center font-['Noto_Sans_Bengali'] text-[15px] font-extrabold text-text-primary">
                  {section.label}({localizeDigits(section.items.length, language)})
                </h2>

                {section.items.map(({ question, number }) => {
                  return (
                    <QuestionCard
                      key={question.id}
                      question={question}
                      index={number - 1}
                      language={language}
                      correctOptionIds={reader.answerKeys.get(question.id) ?? null}
                      answersRevealed={revealState.answersRevealed}
                      isAnswerKeyLoading={reader.isAnswersLoading}
                      isAnswerKeyError={reader.isAnswersError}
                      isBookmarkUpdating={reader.bookmarkUpdatingId === question.id}
                      onBookmarkToggle={reader.toggleBookmark}
                      showSource={mode === 'subject'}
                      institutionShortNames={institutionShortNames}
                      onReport={handleReport}
                    />
                  );
                })}
              </section>
            ))}

            {mode === 'subject' && reader.hasMore ? (
              <div ref={sentinelRef} aria-hidden="true" className="pt-1">
                {reader.isFetchingNextPage ? (
                  <div className="space-y-2.5" role="status">
                    <Skeleton className="h-36 rounded-[20px]" />
                    <Skeleton className="h-36 rounded-[20px]" />
                  </div>
                ) : (
                  <div className="h-6" />
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>

      {questions.length > 0 ? (
        <FloatingAnswerButton
          revealed={revealState.answersRevealed}
          onToggle={() => dispatchReveal({ type: 'toggle-answers' })}
          appearance="circle"
        />
      ) : null}

      {isFilterOpen ? (
        <BankReadFilters
          filters={filters}
          facets={
            facetsQuery.data ?? {
              subject: [],
              chapter: [],
              topic: [],
              institution: [],
              admission_unit: [],
              exam_year: [],
            }
          }
          onChange={updateFilters}
          onClose={() => setIsFilterOpen(false)}
          onReset={resetFilters}
        />
      ) : null}

      {reportQuestion ? (
        <ReportModal
          isOpen={Boolean(reportQuestion)}
          onClose={() => setReportQuestion(null)}
          type="question_issue"
          questionData={reportQuestion}
          onSubmit={async (payload) => {
            await reportMutation.mutateAsync(payload);
            setReportQuestion(null);
          }}
        />
      ) : null}

    </div>
  );
}
