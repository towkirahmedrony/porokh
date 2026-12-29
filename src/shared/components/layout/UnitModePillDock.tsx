import { useNavigate } from 'react-router-dom';
import { FileClock, Timer } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';

export type UnitMode = 'papers' | 'models';

interface UnitModePillDockProps {
  active: UnitMode;
  papersHref: string | null;
  modelsHref: string | null;
}

const TAB_BASE =
  'inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-full px-3 font-bengali text-[15px] font-semibold no-underline transition-colors duration-200 ease-[ease] motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50';

const TAB_ACTIVE =
  'bg-primary text-primary-foreground shadow-[0_2px_6px_rgba(15,23,42,0.18)]';

const TAB_INACTIVE =
  'bg-transparent text-slate-600 hover:text-slate-900 active:bg-slate-900/5 dark:text-slate-300 dark:hover:text-white';

/**
 * Shared two-way mode switcher for a unit's Past Questions and Model Test pages.
 *
 * Both tabs replace the current history entry, so toggling never stacks history
 * entries and the page's own back control still exits to the unit selection.
 */
export default function UnitModePillDock({
  active,
  papersHref,
  modelsHref,
}: UnitModePillDockProps) {
  const navigate = useNavigate();
  const { t } = useLanguage();

  const go = (href: string | null) => {
    if (!href) return;
    navigate(href, { replace: true });
  };

  const papersDisabled = active !== 'papers' && !papersHref;
  const modelsDisabled = active !== 'models' && !modelsHref;

  return (
    <nav
      aria-label={t('questionBank.unitModeDock')}
      className="pk-unit-mode-dock fixed bottom-[calc(18px+env(safe-area-inset-bottom,0px))] left-1/2 z-40 grid min-h-14 -translate-x-1/2 grid-cols-[1fr_1fr] gap-1 rounded-full p-[5px]"
      style={{ width: 'min(calc(100vw - 32px), 340px)' }}
    >
      <button
        type="button"
        aria-current={active === 'papers' ? 'page' : undefined}
        disabled={papersDisabled}
        onClick={() => go(papersHref)}
        className={`${TAB_BASE} ${active === 'papers' ? TAB_ACTIVE : TAB_INACTIVE}`}
      >
        <FileClock className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden="true" />
        <span>{t('admission.hub.tab.papers')}</span>
      </button>

      <button
        type="button"
        aria-current={active === 'models' ? 'page' : undefined}
        disabled={modelsDisabled}
        onClick={() => go(modelsHref)}
        className={`${TAB_BASE} ${active === 'models' ? TAB_ACTIVE : TAB_INACTIVE}`}
      >
        <Timer className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden="true" />
        <span>{t('admission.hub.tab.models')}</span>
      </button>
    </nav>
  );
}
