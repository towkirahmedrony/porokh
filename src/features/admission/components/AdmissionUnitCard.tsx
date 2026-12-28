import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { formatAdmissionCount } from '../lib/admissionLabels';
import type { AdmissionHubUnit } from '../types/admissionHub';
import UniversityLogo from './UniversityLogo';

interface AdmissionUnitCardProps {
  unit: AdmissionHubUnit;
  institutionSlug: string;
  universityName: string;
  universityShortName?: string | null;
  logoUrl: string | null;
}

/**
 * Unit card for the 2-column unit grid.
 *
 * Like the question-bank tiles, the university logo sits on a white disc above
 * the unit name so every university's units are recognisable at a glance. Long
 * names (for example the non-commerce and non-science units) wrap inside the
 * card instead of spilling out of it.
 *
 * A unit without any published paper, model test or bank question is rendered
 * as a dimmed, non-interactive card with "শীঘ্রই আসছে" instead of a dead link.
 */
const AdmissionUnitCard: React.FC<AdmissionUnitCardProps> = ({
  unit,
  institutionSlug,
  universityName,
  universityShortName,
  logoUrl,
}) => {
  const { t, language } = useLanguage();

  const name =
    language === 'en'
      ? unit.nameEn || unit.nameBn
      : unit.nameBn || unit.nameEn || unit.code;

  // Admission lists exams only, so the unit card counts the exams it opens.
  const countLine =
    unit.modelTestCount > 0
      ? t('admission.hub.modelTestCount', {
          count: formatAdmissionCount(unit.modelTestCount, language),
        })
      : '';

  const content = (
    <>
      <span className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full bg-white shadow-[0_2px_10px_rgba(15,23,42,0.10)] ring-1 ring-black/[0.04]">
        <UniversityLogo
          logoUrl={logoUrl}
          name={universityName}
          shortName={universityShortName}
          variant="plain"
          className="h-[44px] w-[44px] rounded-full"
          imageClassName="h-7 w-7"
        />
      </span>

      <span className="mt-2 line-clamp-2 w-full break-words pb-0.5 pt-0.5 font-bengali text-[13px] font-bold leading-relaxed text-text-primary">
        {name}
      </span>

      <span className="mt-1 min-h-[1.625em] font-bengali text-[11px] font-medium leading-relaxed text-text-secondary">
        {unit.isAvailable ? countLine : t('admission.hub.comingSoon')}
      </span>
    </>
  );

  if (!unit.isAvailable) {
    return (
      <div
        aria-disabled="true"
        className="relative flex min-h-[150px] flex-col items-center justify-center rounded-[20px] border border-card-border bg-card-bg px-3 py-3.5 text-center opacity-60"
      >
        {content}
      </div>
    );
  }

  return (
    <Link
      to={`/admission/${encodeURIComponent(institutionSlug)}/${encodeURIComponent(unit.code)}`}
      className="group relative !no-underline [text-decoration-line:none!important] flex min-h-[150px] touch-manipulation select-none flex-col items-center justify-center rounded-[20px] border border-card-border bg-card-bg px-3 py-3.5 text-center transition-[transform,border-color] duration-150 hover:border-primary/40 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none"
    >
      {content}
      <span className="absolute bottom-1.5 right-2 flex text-primary">
        <ChevronRight
          className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </span>
    </Link>
  );
};

export default AdmissionUnitCard;
