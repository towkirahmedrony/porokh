import { useMemo } from 'react';
import { Check, X } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import type {
  QuestionBankFacetOption,
  QuestionBankFacets,
  QuestionBankFilterState,
} from '../types/questionBank';

/**
 * The read screen's filter sheet.
 *
 * The spec keeps filtering out of the way of the questions: one icon in the
 * header opens this sheet instead of a row of chips above the list. Options and
 * their counts come from the bank's own facet read, so an option exists only
 * when it would actually narrow the list that is on screen.
 */

interface FilterGroup {
  key: 'year' | 'universityId' | 'admissionUnitId' | 'chapterId' | 'topicId';
  title: string;
  options: QuestionBankFacetOption[];
}

export function BankReadFilters({
  filters,
  facets,
  onChange,
  onClose,
  onReset,
}: {
  filters: QuestionBankFilterState;
  facets: QuestionBankFacets;
  onChange: (patch: Partial<QuestionBankFilterState>) => void;
  onClose: () => void;
  onReset: () => void;
}) {
  const { t, language } = useLanguage();
  const label = (option: QuestionBankFacetOption) =>
    language === 'en'
      ? option.labelEn || option.labelBn || option.id
      : option.labelBn || option.labelEn || option.id;

  const groups = useMemo<FilterGroup[]>(() => {
    const chapters = filters.subjectId
      ? facets.chapter.filter((option) => option.parentId === filters.subjectId)
      : facets.chapter;
    const chapterIds = new Set(chapters.map((option) => option.id));
    const topics = filters.chapterId
      ? facets.topic.filter((option) => option.parentId === filters.chapterId)
      : facets.topic.filter(
          (option) => !option.parentId || chapterIds.has(option.parentId)
        );

    const all: FilterGroup[] = [
      { key: 'year', title: t('questionBank.year'), options: facets.exam_year },
      {
        key: 'universityId',
        title: t('questionBank.university'),
        options: facets.institution,
      },
      {
        key: 'admissionUnitId',
        title: t('questionBank.unit'),
        options: facets.admission_unit,
      },
      { key: 'chapterId', title: t('questionBank.chapter'), options: chapters },
      { key: 'topicId', title: t('questionBank.topic'), options: topics },
    ];

    return all.filter((group) => group.options.length > 0);
  }, [facets, filters.subjectId, filters.chapterId, t]);

  const activeCount = groups.filter((group) => Boolean(filters[group.key])).length;

  const select = (group: FilterGroup, optionId: string) => {
    const already = filters[group.key] === optionId;
    const patch: Partial<QuestionBankFilterState> = {};
    patch[group.key] = already ? '' : optionId;

    // A chapter belongs to a subject and a topic to a chapter; keeping a stale
    // child selection would return nothing.
    if (group.key === 'chapterId') patch.topicId = '';
    onChange(patch);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40">
      <button
        type="button"
        aria-label={t('common.cancel')}
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('questionBank.filter')}
        className="relative max-h-[82vh] w-full max-w-2xl overflow-y-auto rounded-t-[24px] border-t border-border-color bg-app px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-extrabold text-text-primary">
            {t('questionBank.filter')}
          </h2>
          <div className="flex items-center gap-1">
            {activeCount > 0 ? (
              <button
                type="button"
                onClick={onReset}
                className="min-h-11 rounded-xl px-3 text-[12px] font-bold text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                {t('questionBank.reset')}
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {groups.length === 0 ? (
          <p className="mt-4 text-[12px] text-text-secondary">
            {t('questionBank.hub.emptyBody')}
          </p>
        ) : (
          <div className="mt-3 space-y-4">
            {groups.map((group) => (
              <section key={group.key}>
                <h3 className="px-0.5 text-[11px] font-bold uppercase tracking-wide text-text-secondary">
                  {group.title}
                </h3>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {group.options.map((option) => {
                    const active = filters[group.key] === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => select(group, option.id)}
                        className={`inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border-color bg-surface text-text-primary active:bg-surface-elevated'
                        }`}
                      >
                        {active ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                        <span className="max-w-[12rem] truncate">{label(option)}</span>
                        <span className="tabular-nums opacity-70">
                          {localizeDigits(option.count, language)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 min-h-11 w-full rounded-xl bg-primary text-[13px] font-bold text-primary-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {t('questionBank.applyFilters')}
        </button>
      </div>
    </div>
  );
}

export default BankReadFilters;
