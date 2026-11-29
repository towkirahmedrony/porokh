import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { formatAttemptDate } from '@/shared/lib/attemptFormat';
import type { PastPaperAttempt } from '../types/pastPaper';
import { formatScore } from '../utils/paperBadge';

/**
 * One previous attempt of a paper: which try it was, when it was submitted and
 * the score the server recorded. Tapping it opens the same analysis page the
 * history list opens, so a past paper has one result screen, not two.
 */
export function AttemptCard({ attempt }: { attempt: PastPaperAttempt }) {
  const { t, language } = useLanguage();

  return (
    <Link
      to={`/exam/analysis/${encodeURIComponent(attempt.historyId)}`}
      className="!no-underline [text-decoration-line:none!important] flex items-center gap-3 rounded-2xl border border-card-border bg-card-bg px-3.5 py-3 transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-['Noto_Sans_Bengali'] text-[13.5px] font-extrabold text-text-primary">
          {t('questionBank.paper.attemptNo', {
            no: localizeDigits(String(attempt.attemptNo), language),
          })}
        </span>
        <span className="mt-0.5 block truncate text-[11px] font-medium text-text-secondary">
          {formatAttemptDate(attempt.submittedAt, language)}
        </span>
      </span>

      <span className="shrink-0 text-right">
        <span className="block text-[18px] font-extrabold tabular-nums leading-6 text-text-primary">
          {localizeDigits(formatScore(attempt.score), language)}
        </span>
        <span className="block text-[10px] font-semibold text-text-secondary">
          {t('questionBank.paper.marks')}
        </span>
      </span>

      <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
    </Link>
  );
}

export default AttemptCard;
