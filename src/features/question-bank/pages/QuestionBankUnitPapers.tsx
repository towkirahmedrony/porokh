import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, FileClock, Play, RefreshCw, Search } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import UniversityLogo from '@/features/admission/components/UniversityLogo';
import { useAdmissionHubCatalog } from '@/features/admission/hooks/useAdmissionHub';
import { usePastPaperCatalog } from '../hooks/usePastPaperCatalog';
import { findPastPaperUnit } from '../services/questionBankPastPaperService';
import { fetchMyAttemptedPapers } from '../services/questionBankAttemptService';
import { bankHomeHref, bankPaperHref } from '../utils/bankRoutes';
import { PaperRow } from '../components/PaperRow';
import type { PastPaperAttemptBadge } from '../types/pastPaper';

const DOCK_ITEM_CLASS =
  'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 font-bengali text-[13px] font-bold leading-relaxed transition-colors duration-200 motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring';

/**
 * A unit's past papers, newest first.
 *
 * The header count is the length of this list, and the list is the unit's
 * published `category = 'admission'` papers — the same rows the institution tile
 * counted. A unit with nothing to show says so once, in the body, and the header
 * does not claim a number it cannot back.
 */
export default function QuestionBankUnitPapers() {
  const { unitId = '' } = useParams<{ unitId: string }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { catalog, isPending, isError, refetch } = usePastPaperCatalog();

  const [query, setQuery] = useState('');
  const entry = findPastPaperUnit(catalog, unitId);
  const unit = entry?.unit ?? null;
  const institution = entry?.institution ?? null;

  const papers = useMemo(() => {
    const all = unit?.papers ?? [];
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((paper) =>
      [paper.title, paper.titleEn, paper.yearLabel, paper.examSession]
        .filter(Boolean)
        .some((value) => (value as string).toLowerCase().includes(needle))
    );
  }, [unit, query]);

  const paperIds = useMemo(() => (unit?.papers ?? []).map((paper) => paper.id), [unit]);

  const badgesQuery = useQuery({
    queryKey: ['question-bank', 'paper-attempts', paperIds],
    queryFn: () => fetchMyAttemptedPapers(paperIds),
    enabled: paperIds.length > 0,
    staleTime: 1000 * 60,
  });

  const badges: Record<string, PastPaperAttemptBadge> = badgesQuery.data ?? {};

  // The question-bank catalog has no slug, so the unit's admission page is
  // reached through the shared hub catalog, matched by id (falling back to
  // the Bengali name) for the university and by id then code for the unit.
  // The model-test tab only links once that mapping resolves to an available
  // unit that actually has model tests - never a guessed or empty
  // destination.
  const { data: hubCatalog } = useAdmissionHubCatalog(Boolean(institution && unit));
  const modelTestHref = useMemo(() => {
    if (!institution || !unit || !hubCatalog) return null;
    const university = hubCatalog.find(
      (item) => item.id === institution.id || item.nameBn === institution.nameBn
    );
    const admissionUnit =
      university?.units.find((item) => item.id === unit.id) ??
      university?.units.find((item) => item.code === unit.code);
    if (!university || !admissionUnit || admissionUnit.modelTestCount <= 0 || !admissionUnit.isAvailable) {
      return null;
    }
    return `/admission/${encodeURIComponent(university.slug)}/${encodeURIComponent(admissionUnit.code)}`;
  }, [hubCatalog, institution, unit]);

  const totalQuestions = (unit?.papers ?? []).reduce(
    (sum, paper) => sum + paper.questionCount,
    0
  );

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(institution ? `/question-bank/institution/${institution.id}` : bankHomeHref);
  };

  return (
    <div className="min-h-full bg-app pb-[calc(96px+env(safe-area-inset-bottom,0px))]">
      <div className="mx-auto w-full max-w-3xl px-3 pt-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('questionBank.hub.back')}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          {institution ? (
            <UniversityLogo
              logoUrl={institution.logoUrl}
              name={institution.nameBn}
              shortName={institution.shortName}
              className="h-9 w-9 shrink-0 rounded-xl"
              imageClassName="h-6 w-6"
            />
          ) : null}

          {unit && unit.papers.length > 0 ? (
            <span className="ml-auto min-w-0 py-0.5 text-right font-bengali text-[10.5px] font-bold leading-relaxed text-text-secondary">
              <span className="block">
                {t('questionBank.hub.paperMeta', {
                  count: localizeDigits(unit.papers.length, language),
                })}
              </span>
              <span className="block font-medium">
                {t('questionBank.hub.questionMeta', {
                  count: localizeDigits(totalQuestions, language),
                })}
              </span>
            </span>
          ) : null}
        </div>

        <div className="min-w-0 pt-1">
          <h1 className="truncate py-0.5 font-bengali text-[16px] font-extrabold leading-relaxed text-text-primary">
            {unit
              ? language === 'en'
                ? unit.nameEn || unit.nameBn
                : unit.nameBn
              : t('questionBank.hub.units')}
          </h1>
          {institution ? (
            <p className="truncate py-0.5 font-bengali text-[11px] font-semibold leading-relaxed text-text-secondary">
              {institution.nameBn}
            </p>
          ) : null}
        </div>

        {isError ? (
          <div role="alert" className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center">
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.loadError')}
            </p>
            <button
              type="button"
              onClick={() => void refetch()}
              className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('questionBank.tryAgain')}
            </button>
          </div>
        ) : isPending ? (
          <div className="mt-3 space-y-2.5" role="status">
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-[104px] animate-pulse rounded-2xl bg-surface" />
            ))}
          </div>
        ) : !unit || unit.papers.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-10 text-center">
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.emptyUnitTitle')}
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
              {t('questionBank.hub.emptyUnitBody')}
            </p>
            <button
              type="button"
              onClick={() => navigate(bankHomeHref)}
              className="mt-4 min-h-11 rounded-xl bg-primary px-5 text-[12.5px] font-bold text-primary-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {t('questionBank.hub.title')}
            </button>
          </div>
        ) : (
          <>
            <div className="relative mt-3">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('questionBank.hub.searchExams')}
                aria-label={t('questionBank.hub.searchExams')}
                dir="auto"
                className="h-11 w-full rounded-2xl border border-border-color bg-surface pl-10 pr-3.5 font-bengali text-[13px] text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              />
            </div>

            {papers.length === 0 ? (
              <div className="mt-3 rounded-2xl border border-border-color bg-card-bg px-4 py-8 text-center">
                <p className="text-[13px] font-semibold text-text-primary">
                  {t('questionBank.hub.noResults')}
                </p>
                <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
                  {t('questionBank.hub.noResultsHint')}
                </p>
              </div>
            ) : (
              <div className="mt-3 space-y-2.5">
                {papers.map((paper) => (
                  <PaperRow
                    key={paper.id}
                    paper={paper}
                    href={bankPaperHref(paper.id)}
                    badge={badges[paper.id] ?? null}
                  />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <nav
        aria-label={t('questionBank.unitModeDock')}
        className="fixed bottom-[calc(16px+env(safe-area-inset-bottom,0px))] left-1/2 z-40 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-1 rounded-full border border-card-border bg-white/95 p-1 shadow-[0_10px_30px_-8px_rgba(15,23,42,0.18),0_2px_6px_rgba(15,23,42,0.06)] backdrop-blur-md dark:bg-slate-800/95"
      >
        <button
          type="button"
          aria-current="page"
          className={`${DOCK_ITEM_CLASS} bg-primary text-primary-foreground`}
        >
          <FileClock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('admission.hub.tab.papers')}</span>
        </button>

        {modelTestHref ? (
          <Link
            to={modelTestHref}
            className={`${DOCK_ITEM_CLASS} !no-underline [text-decoration-line:none!important] text-text-secondary hover:text-text-primary active:bg-surface`}
          >
            <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('nav.modelTest')}</span>
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className={`${DOCK_ITEM_CLASS} cursor-not-allowed text-text-secondary opacity-50`}
          >
            <Play className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('nav.modelTest')}</span>
          </span>
        )}
      </nav>
    </div>
  );
}
