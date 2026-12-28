import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, ChevronLeft, ChevronRight, RefreshCw, Search } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { PullToRefresh } from '@/features/groups/components/PullToRefresh';
import { useStage } from '@/features/stage/hooks/useStage';
import { resolveBankMode } from '../utils/bankMode';
import { useQuestionBankHub } from '../hooks/useQuestionBankHub';
import { usePastPaperCatalog } from '../hooks/usePastPaperCatalog';
import { paperCountOf } from '../services/questionBankPastPaperService';
import { hubSubjectRows } from '../utils/questionBankHub';
import {
  bankInstitutionHref,
  bankPaperHref,
  bankSubjectHref,
  bankUnitHref,
} from '../utils/bankRoutes';
import { HubLogoTile } from '../components/hub/HubLogoTile';
import { hubToneFromKey } from '../components/hub/hubTones';
import { HubSubjectTile } from '../components/hub/HubSubjectTile';
import {
  questionBankSessionKey,
  readQuestionBankSession,
  writeQuestionBankSession,
} from '../utils/questionBankSession';
import type { PastPaperInstitution } from '../types/pastPaper';

/**
 * The entrance to the question bank: two shelves, one search.
 *
 * প্রতিষ্ঠান ভিত্তিক is the past papers: an institution, its units, its papers,
 * and from a paper an exam can be taken. বিষয় ভিত্তিক is revision: a subject,
 * its chapters and topics, read with answers hidden. Model tests are not here;
 * they belong to the admission screen.
 *
 * The institution tiles are built from the same query the paper lists are built
 * from, so "৪টি পরীক্ষা" on a tile is four rows on the next screen, never a
 * question count standing in for a paper count.
 */

type BankTab = 'institutions' | 'subjects';

const isBankTab = (value: string | null): value is BankTab =>
  value === 'subjects' || value === 'institutions';

const getScrollParent = (element: HTMLElement | null): HTMLElement | null => {
  let node = element?.parentElement ?? null;
  while (node) {
    const overflowY = window.getComputedStyle(node).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') return node;
    node = node.parentElement;
  }
  return null;
};

const matches = (query: string, ...values: Array<string | null | undefined>) => {
  const needle = query.trim().toLowerCase();
  if (!needle) return false;
  return values.some((value) => (value ?? '').toLowerCase().includes(needle));
};

interface SearchResult {
  key: string;
  href: string;
  label: string;
  meta: string;
  kind: 'institution' | 'unit' | 'paper' | 'subject';
}

export default function QuestionBankHome() {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { stage, goal, status: stageStatus, refresh } = useStage();

  const bankMode = resolveBankMode({
    stage,
    goal,
    // A cached stage with a failed refresh is still the server's last answer.
    status: stage !== null ? 'ready' : stageStatus,
  });

  const params = new URLSearchParams(location.search);
  const tab: BankTab = isBankTab(params.get('tab')) ? (params.get('tab') as BankTab) : 'institutions';
  const level = bankMode.mode === 'admission' ? 'admission' : 'hsc';

  const hub = useQuestionBankHub(bankMode.mode === 'neutral' ? null : bankMode.mode);
  const papers = usePastPaperCatalog();

  const [query, setQuery] = useState('');
  const pageRef = useRef<HTMLDivElement>(null);
  const restoredKeyRef = useRef('');
  const sessionKey = questionBankSessionKey(location.pathname, location.search);

  const subjects = useMemo(() => hubSubjectRows(hub.payload, level), [hub.payload, level]);
  const institutions = papers.catalog;

  useEffect(() => {
    if (papers.isPending || hub.isPending) return;
    if (restoredKeyRef.current === sessionKey) return;

    const stored = readQuestionBankSession(sessionKey);
    const frame = window.requestAnimationFrame(() => {
      restoredKeyRef.current = sessionKey;
      if (!stored) return;
      getScrollParent(pageRef.current)?.scrollTo({ top: stored.scrollY });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [papers.isPending, hub.isPending, sessionKey]);

  useEffect(() => {
    const container = getScrollParent(pageRef.current);
    if (!container) return;

    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        writeQuestionBankSession(sessionKey, { scrollY: container.scrollTop });
      });
    };

    container.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [sessionKey]);

  const switchTab = (next: BankTab) => {
    if (next === tab) return;
    const search = new URLSearchParams();
    if (next === 'subjects') search.set('tab', 'subjects');
    const value = search.toString();
    navigate(
      { pathname: location.pathname, search: value ? `?${value}` : '' },
      { replace: true }
    );
  };

  const results = useMemo<SearchResult[]>(() => {
    if (!query.trim()) return [];
    const found: SearchResult[] = [];

    for (const institution of institutions) {
      if (
        matches(
          query,
          institution.nameBn,
          institution.nameEn,
          institution.shortName
        )
      ) {
        found.push({
          key: `institution-${institution.id}`,
          href: bankInstitutionHref(institution.id),
          label: institution.nameBn,
          meta: t('questionBank.hub.paperMeta', {
            count: localizeDigits(paperCountOf(institution), language),
          }),
          kind: 'institution',
        });
      }

      for (const unit of institution.units) {
        if (
          matches(
            query,
            unit.nameBn,
            unit.nameEn,
            unit.code,
            institution.nameBn,
            institution.shortName
          )
        ) {
          found.push({
            key: `unit-${unit.id}`,
            href: bankUnitHref(unit.id),
            label: unit.nameBn,
            meta: institution.nameBn,
            kind: 'unit',
          });
        }
      }

      for (const unit of institution.units) {
        for (const paper of unit.papers) {
          if (matches(query, paper.title, paper.titleEn, paper.yearLabel)) {
            found.push({
              key: `paper-${paper.id}`,
              href: bankPaperHref(paper.id),
              label: paper.title,
              meta: unit.nameBn,
              kind: 'paper',
            });
          }
        }
      }
    }

    for (const subject of subjects) {
      if (matches(query, subject.labelBn, subject.labelEn, subject.shortName)) {
        found.push({
          key: `subject-${subject.id}`,
          href: bankSubjectHref(subject.id),
          label: subject.labelBn,
          meta: t('questionBank.hub.questionMeta', {
            count: localizeDigits(subject.count, language),
          }),
          kind: 'subject',
        });
      }
    }

    return found.slice(0, 40);
  }, [query, institutions, subjects, language, t]);

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate('/dashboard/home');
  };

  const busy = papers.isFetching || hub.isFetching;
  const failed = papers.isError || (hub.isError && !hub.isFetching);

  return (
    <PullToRefresh
      onRefresh={async () => {
        await Promise.all([papers.refetch(), hub.refetch()]);
      }}
    >
      <div ref={pageRef} className="min-h-full bg-app pb-24">
        <div className="mx-auto w-full max-w-3xl px-3 pt-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleBack}
              aria-label={t('questionBank.hub.back')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            {busy ? (
              <span className="ml-auto py-0.5 text-[10.5px] font-medium leading-relaxed text-text-secondary">
                {t('questionBank.loadingMore')}
              </span>
            ) : null}
          </div>

          <h1 className="pt-1 font-bengali text-[18px] font-extrabold leading-relaxed text-text-primary">
            {t('questionBank.hub.title')}
          </h1>

          <div className="relative mt-2">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('questionBank.hub.searchPlaceholder')}
              aria-label={t('questionBank.hub.searchPlaceholder')}
              dir="auto"
              className="h-12 w-full rounded-2xl border border-border-color bg-surface pl-10 pr-3.5 font-bengali text-[13.5px] text-text-primary placeholder:text-text-secondary focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            />
          </div>

          {!query.trim() ? (
            <div role="tablist" aria-label={t('questionBank.hub.title')} className="mt-3 flex gap-2">
              {(
                [
                  ['institutions', 'questionBank.hub.institutionsTitle'],
                  ['subjects', 'questionBank.hub.subjectsTitle'],
                ] as const
              ).map(([value, labelKey]) => {
                const active = tab === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchTab(value)}
                    className={`min-h-11 flex-1 rounded-full border px-3 font-bengali text-[12.5px] font-extrabold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border-color bg-surface text-text-secondary active:bg-surface-elevated'
                    }`}
                  >
                    {t(labelKey)}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {failed ? (
          <div className="mx-auto mt-4 w-full max-w-3xl px-3">
            <div role="alert" className="rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center">
              <p className="text-[13px] font-semibold text-text-primary">
                {t('questionBank.hub.loadError')}
              </p>
              <button
                type="button"
                onClick={() => {
                  void papers.refetch();
                  void hub.refetch();
                  void refresh();
                }}
                className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                {t('questionBank.tryAgain')}
              </button>
            </div>
          </div>
        ) : query.trim() ? (
          <SearchResults query={query} results={results} />
        ) : tab === 'institutions' ? (
          <InstitutionShelf institutions={institutions} loading={papers.isPending} />
        ) : (
          <SubjectShelf subjects={subjects} loading={hub.isPending} />
        )}
      </div>
    </PullToRefresh>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mt-5 px-1">
      <h2 className="font-bengali text-[15px] font-extrabold text-text-primary">{title}</h2>
      <p className="mt-0.5 text-[11.5px] font-medium text-text-secondary">{subtitle}</p>
    </div>
  );
}

function InstitutionShelf({
  institutions,
  loading,
}: {
  institutions: PastPaperInstitution[];
  loading: boolean;
}) {
  const { t, language } = useLanguage();

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-2">
      <SectionHeading
        title={t('questionBank.hub.institutionsTitle')}
        subtitle={t('questionBank.hub.institutionsSubtitle')}
      />

      {loading ? (
        <div className="mt-3 grid grid-cols-2 gap-3" role="status">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="h-[164px] animate-pulse rounded-[26px] bg-surface" />
          ))}
        </div>
      ) : institutions.length === 0 ? (
        <EmptyShelf />
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {institutions.map((institution, index) => {
            const count = paperCountOf(institution);
            return (
              <div
                key={institution.id}
                className="pk-rise"
                style={{ animationDelay: `${Math.min(index, 8) * 28}ms` }}
              >
                <HubLogoTile
                  href={bankInstitutionHref(institution.id)}
                  label={
                    language === 'en'
                      ? institution.nameEn || institution.nameBn
                      : institution.nameBn
                  }
                  meta={t('questionBank.hub.paperMeta', {
                    count: localizeDigits(count, language),
                  })}
                  logoUrl={institution.logoUrl}
                  shortName={institution.shortName}
                  tone={hubToneFromKey(institution.id)}
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SubjectShelf({
  subjects,
  loading,
}: {
  subjects: ReturnType<typeof hubSubjectRows>;
  loading: boolean;
}) {
  const { t, language } = useLanguage();

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-2">
      <SectionHeading
        title={t('questionBank.hub.subjectsTitle')}
        subtitle={t('questionBank.hub.subjectsSubtitle')}
      />

      {loading ? (
        <div className="mt-3 grid grid-cols-2 gap-2.5" role="status">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="flex min-h-[132px] flex-col items-center justify-center rounded-[20px] border border-card-border bg-card-bg p-3.5"
            >
              <div className="h-12 w-12 animate-pulse rounded-[16px] bg-surface motion-reduce:animate-none" />
              <div className="mt-3 h-[40.5px] w-11/12 animate-pulse rounded-md bg-surface motion-reduce:animate-none" />
              <div className="mt-1.5 h-4 w-2/5 animate-pulse rounded bg-surface motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      ) : subjects.length === 0 ? (
        <EmptyShelf />
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {subjects.map((subject, index) => {
            const count = localizeDigits(subject.count, language);

            return (
              <HubSubjectTile
                key={subject.id}
                href={bankSubjectHref(subject.id)}
                subjectId={subject.id}
                label={language === 'en' ? subject.labelEn || subject.labelBn : subject.labelBn}
                nameBn={subject.labelBn}
                nameEn={subject.labelEn}
                meta={t('questionBank.hub.questionMeta', { count })}
                delayMs={Math.min(index, 8) * 28}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}

function EmptyShelf() {
  const { t } = useLanguage();

  return (
    <div className="mt-3 rounded-[22px] border border-border-color bg-card-bg px-4 py-8 text-center">
      <p className="text-[13px] font-semibold text-text-primary">
        {t('questionBank.hub.emptyTitle')}
      </p>
      <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
        {t('questionBank.hub.emptyBody')}
      </p>
    </div>
  );
}

const KIND_LABEL_KEY = {
  institution: 'questionBank.hub.kindInstitution',
  unit: 'questionBank.hub.kindUnit',
  paper: 'questionBank.hub.kindPaper',
  subject: 'questionBank.hub.kindSubject',
} as const;

function SearchResults({ query, results }: { query: string; results: SearchResult[] }) {
  const { t } = useLanguage();

  return (
    <div className="mx-auto mt-4 w-full max-w-3xl px-3">
      <p className="px-1 text-[11.5px] font-semibold text-text-secondary">
        {t('questionBank.hub.resultsFor', { query: query.trim() })}
      </p>

      {results.length === 0 ? (
        <div className="mt-3 rounded-[22px] border border-border-color bg-card-bg px-4 py-8 text-center">
          <p className="text-[13px] font-semibold text-text-primary">
            {t('questionBank.hub.noResults')}
          </p>
          <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
            {t('questionBank.hub.noResultsHint')}
          </p>
        </div>
      ) : (
        <ul className="mt-2 space-y-2">
          {results.map((result) => (
            <li key={result.key}>
              <Link
                to={result.href}
                className="!no-underline [text-decoration-line:none!important] flex min-h-[62px] items-center gap-3 rounded-2xl border border-card-border bg-card-bg px-3.5 py-2.5 transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate py-0.5 font-bengali text-[13.5px] font-bold leading-relaxed text-text-primary">
                    {result.label}
                  </span>
                  <span className="mt-0.5 block truncate py-0.5 font-bengali text-[11px] font-medium leading-relaxed text-text-secondary">
                    {t(KIND_LABEL_KEY[result.kind])} · {result.meta}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
