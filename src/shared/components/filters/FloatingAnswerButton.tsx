import React from 'react';
import { BookOpen, BookOpenCheck, Eye } from 'lucide-react';

import { useLanguage } from '@/shared/i18n/LanguageProvider';

interface Props {
  revealed: boolean;
  onToggle: () => void;
  /**
   * `pill` names the action; `circle` is the round eye a read page uses, where
   * the label would cover the question it sits next to. Both sit above the
   * bottom navigation and stay there while the page scrolls.
   */
  appearance?: 'pill' | 'circle';
}

/**
 * Show/hide every answer on the page.
 *
 * It stays fixed above the bottom navigation. Hiding it while the reader
 * scrolled meant the one control that explains an answer disappeared exactly
 * when a question came into view, so visibility never changes with scroll.
 */
export const FloatingAnswerButton: React.FC<Props> = ({
  revealed,
  onToggle,
  appearance = 'pill',
}) => {
  const { t } = useLanguage();

  return (
    <button
      type="button"
      aria-pressed={revealed}
      onClick={onToggle}
      aria-label={revealed ? t('common.hideAllAnswers') : t('common.showAllAnswers')}
      className={`fixed bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] right-4 z-40 inline-flex items-center justify-center shadow-lg transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring active:scale-95 motion-reduce:transition-none md:bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] md:right-6 ${
        appearance === 'circle'
          ? 'h-14 w-14 rounded-full'
          : 'min-h-11 gap-2 rounded-full border px-3.5 text-xs font-bold'
      } ${
        revealed
          ? 'bg-emerald-600 text-white shadow-emerald-600/25 hover:bg-emerald-700'
          : `bg-card-bg text-text-primary hover:bg-surface ${
              appearance === 'circle' ? '' : 'border-card-border'
            }`
      }`}
    >
      {revealed ? (
        <BookOpenCheck className={appearance === 'circle' ? 'h-6 w-6' : 'h-4 w-4'} aria-hidden="true" />
      ) : (
        appearance === 'circle' ? (
          <Eye className="h-6 w-6" aria-hidden="true" />
        ) : (
          <BookOpen className="h-4 w-4" aria-hidden="true" />
        )
      )}
      {appearance === 'pill'
        ? revealed
          ? t('common.hideAllAnswers')
          : t('common.showAllAnswers')
        : null}
    </button>
  );
};

export default FloatingAnswerButton;
