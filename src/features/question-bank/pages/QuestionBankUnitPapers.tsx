import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, RefreshCw, Search } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import UnitModePillDock from '@/shared/components/layout/UnitModePillDock';
import UnitDownloadControl from '@/features/offline-content/components/UnitDownloadControl';
import type { DownloadablePaper } from '@/features/offline-content/unitDownload';
import UniversityLogo from '@/features/admission/components/UniversityLogo';
import { useAdmissionHubCatalog } from '@/features/admission/hooks/useAdmissionHub';
import { usePastPaperCatalog } from '../hooks/usePastPaperCatalog';
import { findPastPaperUnit } from '../services/questionBankPastPaperService';
import { fetchMyAttemptedPapers } from '../services/questionBankAttemptService';
import { bankHomeHref, bankPaperHref } from '../utils/bankRoutes';
import { PaperRow } from '../components/PaperRow';
import type { PastPaperAttemptBadge } from '../types/pastPaper';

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
  // Resolving from unitId too keeps the switcher two-way even for a unit
  // that has model tests but no published past papers yet.
  const { data: hubCatalog } = useAdmissionHubCatalog(Boolean(unitId));
  const hubMatch = useMemo(() => {
    if (!hubCatalog) return null;
    const university = institution
      ? hubCatalog.find(
          (item) => item.id === institution.id || item.nameBn === institution.nameBn
        )
      : hubCatalog.find((item) =>
          item.units.some((candidate) => candidate.id === unitId)
        );
    const admissionUnit =
      university?.units.find((item) => item.id === unitId) ??
      (unit
        ? university?.units.find((item) => item.id === unit.id) ??
          university?.units.find((item) => item.code === unit.code)
        : undefined);
    if (
      !university ||
      !admissionUnit ||
      admissionUnit.modelTestCount <= 0 ||
      !admissionUnit.isAvailable
    ) {
      return null;
    }
    return { university, admissionUnit };
  }, [hubCatalog, institution, unit, unitId]);

  const modelTestHref = hubMatch
    ? `/admission/${encodeURIComponent(hubMatch.university.slug)}/${encodeURIComponent(hubMatch.admissionUnit.code)}`
    : null;

  const unitDisplayName = unit
    ? language === 'en'
      ? unit.nameEn || unit.nameBn
      : unit.nameBn
    : hubMatch
      ? language === 'en'
        ? hubMatch.admissionUnit.nameEn || hubMatch.admissionUnit.nameBn
        : hubMatch.admissionUnit.nameBn
      : t('questionBank.hub.units');

  const institutionDisplayName = institution
    ? institution.nameBn
    : hubMatch
      ? language === 'en'
        ? hubMatch.university.nameEn || hubMatch.university.nameBn
        : hubMatch.university.nameBn
      : null;

  const totalQuestions = (unit?.papers ?? []).reduce(
    (sum, paper) => sum + paper.questionCount,
    0
  );

  // The same shape the model-test tab hands the download card, so one card and
  // one service serve both tabs.
  const downloadablePapers = useMemo<DownloadablePaper[]>(
    () =>
      (unit?.papers ?? []).map((paper) => ({
        id: paper.id,
        title: paper.title,
        titleEn: paper.titleEn,
        examYearLabel: paper.yearLabel,
        examSession: paper.examSession,
        isPremium: paper.isPremium,
        questionCount: paper.questionCount,
        durationMin: paper.durationMin,
        totalMarks: paper.totalMarks,
        negativeMarks: paper.negativeMarks,
      })),
    [unit]
  );

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    if (institution) {
      navigate(`/question-bank/institution/${institution.id}`);
      return;
    }
    if (hubMatch) {
      navigate(`/admission/${encodeURIComponent(hubMatch.university.slug)}`);
      return;
    }
    navigate(bankHomeHref);
  };

  return (
    <div className="min-h-full bg-app pb-[calc(104px+env(safe-area-inset-bottom,0px))]">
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
          ) : hubMatch ? (
            <UniversityLogo
              logoUrl={hubMatch.university.logoUrl}
              name={hubMatch.university.nameBn}
              shortName={hubMatch.university.shortName}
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
            {unitDisplayName}
          </h1>
          {institutionDisplayName ? (
            <p className="truncate py-0.5 font-bengali text-[11px] font-semibold leading-relaxed text-text-secondary">
              {institutionDisplayName}
            </p>
          ) : null}
        </div>

        {/* Native only: the component itself renders nothing on the website. */}
        {unit && unit.papers.length > 0 ? (
          <UnitDownloadControl
            unitId={unit.id}
            kind="papers"
            unitName={unitDisplayName}
            universityName={institutionDisplayName ?? ''}
            papers={downloadablePapers}
          />
        ) : null}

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

      <UnitModePillDock
        active="papers"
        papersHref={null}
        modelsHref={modelTestHref}
      />
    </div>
  );
}
