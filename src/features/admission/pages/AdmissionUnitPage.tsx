import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { Skeleton } from '@/shared/components/ui/Skeleton';
import { AdmissionBreadcrumb } from '../components/AdmissionBreadcrumb';
import { AdmissionState } from '../components/AdmissionState';
import AdmissionPaperRow from '../components/AdmissionPaperRow';
import UniversityLogo from '../components/UniversityLogo';
import { useAdmissionUnitHub } from '../hooks/useAdmissionHub';
import { formatAdmissionCount } from '../lib/admissionLabels';
import UnitDownloadControl from '@/features/offline-content/components/UnitDownloadControl';
import UnitModePillDock from '@/shared/components/layout/UnitModePillDock';

/**
 * Admission → University → Unit.
 *
 * This surface is for taking exams: the unit's model tests only. Past papers
 * and the question bank live on the Question Bank screen, which is reached from
 * the dashboard; this page does not repeat that navigation.
 */
const AdmissionUnitPage: React.FC = () => {
  const { institutionSlug, unitCode } = useParams<{
    institutionSlug: string;
    unitCode: string;
  }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const unitQuery = useAdmissionUnitHub(institutionSlug, unitCode);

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
      <div className="mx-auto w-full max-w-5xl pb-8">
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
      <div className="mx-auto w-full max-w-5xl space-y-3 pb-8">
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
      <div className="mx-auto w-full max-w-5xl pb-8">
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

  const pastPapersHref = `/question-bank/unit/${encodeURIComponent(content.unit.id)}`;

  return (
    <div className="mx-auto w-full max-w-5xl pb-[calc(104px+env(safe-area-inset-bottom,0px))]">
      <AdmissionBreadcrumb items={breadcrumbItems} />

      <header>
        <div className="flex items-center gap-2.5">
        <Link
          to={`/admission/${encodeURIComponent(content.university.slug)}`}
          aria-label={t('admission.back')}
          className="!no-underline [text-decoration-line:none!important] inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-card-border bg-card-bg text-text-secondary transition-colors hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>

        <UniversityLogo
          logoUrl={content.university.logoUrl}
          name={universityName}
          shortName={content.university.shortName}
          className="h-8 w-8 shrink-0"
          imageClassName="h-5 w-5"
        />

        {content.modelTests.length > 0 && (
          <span className="ml-auto min-w-0 py-0.5 text-right font-bengali text-[11px] font-semibold leading-relaxed text-text-secondary">
            {t('admission.hub.modelTestCount', {
              count: formatAdmissionCount(content.modelTests.length, language),
            })}
          </span>
        )}
        </div>

        <div className="min-w-0 pt-1">
          <p className="truncate py-0.5 font-bengali text-[11px] leading-relaxed text-text-secondary">
            {universityName}
          </p>
          <div className="flex items-center gap-1.5">
            <h1 className="min-w-0 truncate py-0.5 font-['Noto_Sans_Bengali'] text-base font-bold leading-relaxed text-text-primary">
              {unitName}
            </h1>
            <span className="shrink-0 rounded-md bg-badge-bg px-1.5 py-1 font-bengali text-[10px] font-bold uppercase leading-relaxed text-badge-text">
              {content.unit.code}
            </span>
          </div>
        </div>
      </header>

      {/* Native only: the component itself renders nothing on the website. */}
      <UnitDownloadControl
        unitId={content.unit.id}
        unitName={unitName}
        universityName={universityName}
        papers={content.modelTests}
      />

      <div className="mt-3 space-y-3">
        <section className="space-y-2">
          <h2 className="px-1 text-[13px] font-extrabold text-text-primary">
            {t('admission.hub.tab.models')}
          </h2>

          {content.modelTests.length === 0 ? (
            <AdmissionState
              variant="empty"
              title={t('admission.hub.emptyModels')}
              message={t('admission.hub.emptyModelsHint')}
            />
          ) : (
            <div className="space-y-2.5">
              {content.modelTests.map((paper) => (
                <AdmissionPaperRow key={paper.id} paper={paper} onStart={startExam} />
              ))}
            </div>
          )}
        </section>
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
