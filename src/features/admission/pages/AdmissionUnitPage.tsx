import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Search } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { Skeleton } from '@/shared/components/ui/Skeleton';
import { AdmissionBreadcrumb } from '../components/AdmissionBreadcrumb';
import { AdmissionState } from '../components/AdmissionState';
import AdmissionPaperRow from '../components/AdmissionPaperRow';
import UniversityLogo from '../components/UniversityLogo';
import { useAdmissionUnitHub } from '../hooks/useAdmissionHub';
import UnitDownloadControl from '@/features/offline-content/components/UnitDownloadControl';
import type { DownloadablePaper } from '@/features/offline-content/unitDownload';
import UnitModePillDock from '@/shared/components/layout/UnitModePillDock';

/**
 * Admission → University → Unit.
 *
 * Lists the unit's model tests in the same layout as its Past Questions page,
 * with the shared pill dock switching between the two for this unit.
 */
const AdmissionUnitPage: React.FC = () => {
  const { institutionSlug, unitCode } = useParams<{
    institutionSlug: string;
    unitCode: string;
  }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const unitQuery = useAdmissionUnitHub(institutionSlug, unitCode);
  const [query, setQuery] = useState('');

  const content = unitQuery.data ?? null;

  const unitName = content
    ? language === 'en'
      ? content.unit.nameEn || content.unit.nameBn
      : content.unit.nameBn || content.unit.nameEn || content.unit.code
    : '';

  const universityName = content
    ? language === 'en'
      ? content.university.nameEn || content.university.nameBn
      : content.university.nameBn || content.university.nameEn || ''
    : '';

  const breadcrumbItems = [
    { label: t('nav.home'), to: '/dashboard/home' },
    { label: t('admission.title'), to: '/admission' },
    {
      label: universityName || t('admission.universityNotFound'),
      to: content
        ? `/admission/${encodeURIComponent(content.university.slug)}`
        : '/admission',
    },
    { label: unitName || t('admission.unitNotFound') },
  ];

  if (unitQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 pt-1 pb-8">
        <AdmissionState
          variant="error"
          title={t('admission.errorTitle')}
          message={t('admission.errorMessage')}
          actionLabel={t('admission.retry')}
          onAction={() => unitQuery.refetch()}
        />
      </div>
    );
  }

  if (unitQuery.isLoading) {
    return (
      <div className="mx-auto w-full max-w-3xl space-y-3 px-3 pt-1 pb-8">
        <Skeleton className="h-5 w-56" />
        <Skeleton className="h-24 w-full rounded-[20px] bg-surface-elevated" />
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton
            key={`admission-hub-skeleton-${index}`}
            className="h-28 w-full rounded-2xl bg-surface-elevated"
          />
        ))}
      </div>
    );
  }

  if (!content) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 pt-1 pb-8">
        <AdmissionBreadcrumb items={breadcrumbItems} />
        <AdmissionState
          variant="not-found"
          title={t('admission.notFoundTitle')}
          message={t('admission.unitNotFound')}
          actionLabel={t('admission.backToAdmission')}
          onAction={() => navigate('/admission')}
        />
      </div>
    );
  }

  const startExam = (examId: string) => {
    navigate(`/admission/exam/${encodeURIComponent(examId)}`);
  };

  const modelTests = content.modelTests;
  const totalQuestions = modelTests.reduce(
    (sum, paper) => sum + paper.questionCount,
    0
  );
  const needle = query.trim().toLowerCase();
  const filteredModelTests = needle
    ? modelTests.filter((paper) =>
        [paper.title, paper.titleEn, paper.examYearLabel, paper.examSession]
          .filter(Boolean)
          .some((value) => (value as string).toLowerCase().includes(needle))
      )
    : modelTests;

  const pastPapersHref = `/question-bank/unit/${encodeURIComponent(content.unit.id)}`;

  // The same shape the past-question tab hands the download card, so one card
  // and one service serve both tabs.
  const downloadablePapers: DownloadablePaper[] = modelTests.map((paper) => ({
    id: paper.id,
    title: paper.title,
    titleEn: paper.titleEn,
    examYearLabel: paper.examYearLabel,
    examSession: paper.examSession,
    isPremium: paper.isPremium,
    startTime: paper.startTime,
    endTime: paper.endTime,
    questionCount: paper.questionCount,
    durationMin: paper.durationMin,
    totalMarks: paper.totalMarks,
    negativeMarks: paper.defaultNegativeMarks,
  }));

  return (
    <div className="min-h-full bg-app pb-[calc(104px+env(safe-area-inset-bottom,0px))]">
      <div className="mx-auto w-full max-w-3xl px-3 pt-1">
        <div className="flex items-center gap-1">
          <Link
            to={`/admission/${encodeURIComponent(content.university.slug)}`}
            aria-label={t('admission.back')}
            className="!no-underline [text-decoration-line:none!important] inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </Link>

          <UniversityLogo
            logoUrl={content.university.logoUrl}
            name={universityName}
            shortName={content.university.shortName}
            className="h-9 w-9 shrink-0 rounded-xl"
            imageClassName="h-6 w-6"
          />

          {modelTests.length > 0 ? (
            <span className="ml-auto min-w-0 py-0.5 text-right font-bengali text-[10.5px] font-bold leading-relaxed text-text-secondary">
              <span className="block">
                {t('admission.hub.modelCount', {
                  count: localizeDigits(String(modelTests.length), language),
                })}
              </span>
              <span className="block font-medium">
                {t('questionBank.hub.questionMeta', {
                  count: localizeDigits(String(totalQuestions), language),
                })}
              </span>
            </span>
          ) : null}
        </div>

        <div className="min-w-0 pt-1">
          <h1 className="truncate py-0.5 font-bengali text-[16px] font-extrabold leading-relaxed text-text-primary">
            {unitName}
          </h1>
          <p className="truncate py-0.5 font-bengali text-[11px] font-semibold leading-relaxed text-text-secondary">
            {universityName}
          </p>
        </div>

        {/* Native only: the component itself renders nothing on the website. */}
        <UnitDownloadControl
          unitId={content.unit.id}
          kind="models"
          unitName={unitName}
          universityName={universityName}
          papers={downloadablePapers}
        />

        {modelTests.length === 0 ? (
          <div className="mt-4">
            <AdmissionState
              variant="empty"
              title={t('admission.hub.emptyModels')}
              message={t('admission.hub.emptyModelsHint')}
            />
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

            {filteredModelTests.length === 0 ? (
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
                {filteredModelTests.map((paper) => (
                  <AdmissionPaperRow key={paper.id} paper={paper} onStart={startExam} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      <UnitModePillDock
        active="models"
        papersHref={pastPapersHref}
        modelsHref={null}
      />
    </div>
  );
};

export default AdmissionUnitPage;
