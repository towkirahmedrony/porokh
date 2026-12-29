import React from 'react';
import {
  AlertCircle,
  CalendarDays,
  ChevronRight,
  Clock3,
  FileText,
  Timer,
  Trophy,
} from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import type { AdmissionHubPaper } from '../types/admissionHub';

interface AdmissionPaperRowProps {
  paper: AdmissionHubPaper;
  onStart: (examId: string) => void;
}

const formatMarks = (value: number): string => String(Number(value));

/**
 * Compact model-test row for the unit hub, styled exactly like the unit's
 * Past Questions cards: top badge, bold title, icon-led metadata and the
 * whole card opens the exam.
 *
 * The backend attempt start still owns access and quota checks; on the free
 * platform every paper is open, and this component never bypasses
 * that check.
 */
const AdmissionPaperRow: React.FC<AdmissionPaperRowProps> = ({
  paper,
  onStart,
}) => {
  const { t, language } = useLanguage();

  const title =
    language === 'en' && paper.titleEn ? paper.titleEn : paper.title;
  const yearLabel = paper.examYearLabel || paper.examSession;
  const trailingNumber = title.match(/(?:[0-9]+|[০-৯]+)\s*$/);
  const badgeLabel = yearLabel
    ? localizeDigits(yearLabel, language)
    : [
        t('nav.modelTest'),
        trailingNumber
          ? localizeDigits(trailingNumber[0].trim(), language)
          : null,
      ]
        .filter(Boolean)
        .join(' ');
  const BadgeIcon = yearLabel ? CalendarDays : Timer;

  const chips = [
    paper.durationMin !== null ? (
      <span key="duration" className="inline-flex items-center gap-1">
        <Clock3 className="h-3.5 w-3.5 text-info" aria-hidden="true" />
        {t('questionBank.paper.durationValue', {
          value: localizeDigits(String(paper.durationMin), language),
        })}
      </span>
    ) : null,
    <span key="questions" className="inline-flex items-center gap-1">
      <FileText className="h-3.5 w-3.5 text-success" aria-hidden="true" />
      {t('questionBank.paper.questionValue', {
        value: localizeDigits(String(paper.questionCount), language),
      })}
    </span>,
    paper.totalMarks !== null ? (
      <span key="marks" className="inline-flex items-center gap-1">
        <Trophy className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
        {t('questionBank.paper.marksValue', {
          value: localizeDigits(formatMarks(paper.totalMarks), language),
        })}
      </span>
    ) : null,
    paper.defaultNegativeMarks !== null && paper.defaultNegativeMarks > 0 ? (
      <span key="negative" className="inline-flex items-center gap-1">
        <AlertCircle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
        {t('admission.hub.negative', {
          value: localizeDigits(
            formatMarks(paper.defaultNegativeMarks),
            language
          ),
        })}
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    <button
      type="button"
      onClick={() => onStart(paper.id)}
      aria-label={`${t('admission.startExam')} — ${title}`}
      className="flex w-full items-start gap-2 rounded-2xl border border-card-border bg-card-bg p-3.5 text-left transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
    >
      <span className="min-w-0 flex-1">
        <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-border-color bg-surface px-1.5 py-0.5 text-[10px] font-bold text-text-secondary">
          <BadgeIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate leading-relaxed">{badgeLabel}</span>
        </span>

        <span className="mt-1.5 block font-['Noto_Sans_Bengali'] text-[14px] font-extrabold leading-relaxed text-text-primary">
          {title}
        </span>

        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-bengali text-[11px] font-medium leading-relaxed text-text-secondary">
          {chips}
        </span>
      </span>

      <ChevronRight
        className="mt-1 h-4 w-4 shrink-0 text-text-secondary"
        aria-hidden="true"
      />
    </button>
  );
};

export default AdmissionPaperRow;
