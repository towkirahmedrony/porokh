import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, RefreshCw } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import UniversityLogo from '@/features/admission/components/UniversityLogo';
import { HubLogoTile } from '../components/hub/HubLogoTile';
import { hubToneFromKey } from '../components/hub/hubTones';
import { usePastPaperCatalog } from '../hooks/usePastPaperCatalog';
import { bankHomeHref, bankUnitHref } from '../utils/bankRoutes';

/**
 * One institution and its units.
 *
 * Only units that hold at least one published paper are offered, and the number
 * on each tile is the number of papers behind it. That is the fix for the unit
 * whose header once counted question references: a unit with no paper is not
 * promised here at all, and the list it opens is counted the same way.
 */
export default function QuestionBankInstitution() {
  const { institutionId = '' } = useParams<{ institutionId: string }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { catalog, isPending, isError, refetch } = usePastPaperCatalog();

  const institution = catalog.find((item) => item.id === institutionId) ?? null;
  const units = (institution?.units ?? []).filter((unit) => unit.papers.length > 0);

  const name = institution
    ? language === 'en'
      ? institution.nameEn || institution.nameBn
      : institution.nameBn
    : '';

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(bankHomeHref);
  };

  return (
    <div className="min-h-full bg-app pb-24">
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

          <h1 className="min-w-0 flex-1 py-1.5 font-bengali text-[16px] font-extrabold leading-snug text-text-primary">
            <span className="line-clamp-2">
              {institution
                ? t('questionBank.hub.institutionTitle', { name })
                : t('questionBank.hub.units')}
            </span>
          </h1>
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
          <div className="mt-3 grid grid-cols-2 gap-3" role="status">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="h-[164px] animate-pulse rounded-[26px] bg-surface" />
            ))}
          </div>
        ) : !institution || units.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-10 text-center">
            <p className="text-[13px] font-semibold text-text-primary">
              {t('questionBank.hub.emptyTitle')}
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
              {t('questionBank.hub.emptyBody')}
            </p>
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {units.map((unit, index) => (
              <div
                key={unit.id}
                className="pk-rise"
                style={{ animationDelay: `${Math.min(index, 8) * 28}ms` }}
              >
                <HubLogoTile
                  href={bankUnitHref(unit.id)}
                  label={
                    language === 'en' ? unit.nameEn || unit.nameBn : unit.nameBn
                  }
                  meta={t('questionBank.hub.paperMeta', {
                    count: localizeDigits(unit.papers.length, language),
                  })}
                  logoUrl={institution?.logoUrl ?? null}
                  shortName={unit.code}
                  tone={hubToneFromKey(unit.id)}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
