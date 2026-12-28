import { Link } from 'react-router-dom';
import { CalendarDays, ChevronRight, Clock3, FileText, Trophy } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import type { PastPaper, PastPaperAttemptBadge } from '../types/pastPaper';
import { formatScore } from '../utils/paperBadge';

/**
 * One past paper in a unit's list.
 *
 * The whole card is the link, so the paper's title, its printed numbers and its
 * attempt badge are one target. The badge is printed only when the server says
 * this student already sat the paper, and then it is the server's count and
 * best score, not something recalculated here.
 */
export function PaperRow({
  paper,
  href,
  badge,
}: {
  paper: PastPaper;
  href: string;
  badge?: PastPaperAttemptBadge | null;
}) {
  const { t, language } = useLanguage();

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
          value: localizeDigits(String(paper.totalMarks), language),
        })}
      </span>
    ) : null,
  ].filter(Boolean);

  return (
    <Link
      to={href}
      className="!no-underline [text-decoration-line:none!important] flex items-start gap-2 rounded-2xl border border-card-border bg-card-bg p-3.5 transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
    >
      <span className="min-w-0 flex-1">
        {paper.yearLabel ? (
          <span className="inline-flex max-w-full items-center gap-1 rounded-md border border-border-color bg-surface px-1.5 py-0.5 text-[10px] font-bold text-text-secondary">
            <CalendarDays className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="leading-relaxed truncate">
              {localizeDigits(paper.yearLabel, language)}
            </span>
          </span>
        ) : null}

        <span className="mt-1.5 block font-['Noto_Sans_Bengali'] text-[14px] font-extrabold leading-relaxed text-text-primary">
          {language === 'en' ? paper.titleEn || paper.title : paper.title}
        </span>

        <span className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 font-bengali text-[11px] font-medium leading-relaxed text-text-secondary">
          {chips}
        </span>

        {badge && badge.attempts > 0 ? (
          <span className="mt-2 inline-flex max-w-full items-center rounded-full bg-primary/[0.10] px-2 py-1 font-bengali text-[10.5px] font-bold leading-relaxed text-primary">
            {t('questionBank.attemptBadge', {
              attempts: localizeDigits(String(badge.attempts), language),
              score: localizeDigits(formatScore(badge.bestScore), language),
            })}
          </span>
        ) : null}
      </span>

      <ChevronRight
        className="mt-1 h-4 w-4 shrink-0 text-text-secondary"
        aria-hidden="true"
      />
    </Link>
  );
}

export default PaperRow;
