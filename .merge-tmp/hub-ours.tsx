import { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { BookOpen, Building2, ChevronLeft, RefreshCw, Search } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import { PullToRefresh } from '@/features/groups/components/PullToRefresh';
import { useStage } from '@/features/stage/hooks/useStage';
import { resolveBankMode } from '../utils/bankMode';
import { useQuestionBankHub } from '../hooks/useQuestionBankHub';
import {
  findSection,
  hasMoreColleges,
  hubAllAdmissionHref,
  hubAllCollegesHref,
  hubAllUniversitiesHref,
  hubCollegeRows,
  hubInstitutionHref,
  hubSearchHref,
  hubSubjectBrowseHref,
  hubSubjectsHref,
  hubTrackHref,
  hubUniversityPageHref,
  hubUniversityRows,
  isThinTrack,
} from '../utils/questionBankHub';
import {
  questionBankSessionKey,
  readQuestionBankSession,
  writeQuestionBankSession,
} from '../utils/questionBankSession';
import type {
  QuestionBankHubMode,
  QuestionBankHubPayload,
  QuestionBankHubRow,
} from '../types/questionBankHub';
import type { QuestionBankTrack } from '../types/questionBank';
import { HubRow, HubRowList } from '../components/hub/HubRow';
import { HubSection } from '../components/hub/HubSection';
import { HubSkeleton } from '../components/hub/HubSkeleton';

/**
 * The entrance to the question bank.
 *
 * Two tabs, one job each: প্রতিষ্ঠান browses past questions by university, board
 * or college, and বিষয় browses them by subject, chapter and topic. Both open
 * the same list with the filters their numbers were counted with, so a count
 * and the rows behind it cannot drift apart.
 *
 * Stage handling mirrors the list on purpose: a stage that has not arrived is a
 * skeleton, never a guess. The one difference is a failed stage refresh with a
 * previously cached answer: the last server answer is used rather than hiding
 * the bank behind a spinner forever.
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

const trackLabelKey = (track: QuestionBankTrack) =>
  track === 'medical'
    ? 'questionBank.hub.sectionMedical'
    : track === 'engineering'
      ? 'questionBank.hub.sectionEngineering'
      : 'questionBank.hub.sectionUniversities';

export default function QuestionBankHub() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const { stage, goal, status: stageStatus, refresh } = useStage();

  // A cached stage plus a failed refresh is still the server's last answer.
  const bankMode = resolveBankMode({
    stage,
    goal,
    status: stage !== null ? 'ready' : stageStatus,
  });

  const params = new URLSearchParams(location.search);
  const urlMode: QuestionBankHubMode =
    params.get('mode') === 'admission' ? 'admission' : 'hsc';
  const requestedTab: BankTab = isBankTab(params.get('tab'))
    ? (params.get('tab') as BankTab)
    : 'institutions';

  const requestedMode: QuestionBankHubMode | null =
    bankMode.mode === 'neutral' ? null : bankMode.mode === 'admission' ? 'admission' : urlMode;

  const { payload, isPending, isError, error, refetch, isFetching } =
    useQuestionBankHub(requestedMode);

  const pageRef = useRef<HTMLDivElement>(null);
  const restoredKeyRef = useRef('');

  const activeMode = payload.mode ?? requestedMode;
  const activeLevel = activeMode === 'admission' ? 'admission' : 'hsc';
  const sessionKey = questionBankSessionKey(location.pathname, location.search);

  // The hub is a page students return to after every drill-down, so its scroll
  // position is restored the way the list restores its own. It waits for the
  // payload: restoring before the rows exist would scroll a short page to the
  // top and lose the position anyway.
  useEffect(() => {
    if (isPending || isError) return;
    if (restoredKeyRef.current === sessionKey) return;

    const stored = readQuestionBankSession(sessionKey);
    const frame = window.requestAnimationFrame(() => {
      restoredKeyRef.current = sessionKey;
      if (!stored) return;
      getScrollParent(pageRef.current)?.scrollTo({ top: stored.scrollY });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [isPending, isError, sessionKey]);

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

  useEffect(() => {
    if (!error) return;
    console.error('[question-bank] hub request failed', { mode: requestedMode, error });
  }, [error, requestedMode]);

  const switchMode = (next: QuestionBankHubMode) => {
    const search = new URLSearchParams();
    if (next === 'admission') search.set('mode', 'admission');
    if (requestedTab === 'subjects') search.set('tab', 'subjects');
    const query = search.toString();
    navigate(
      { pathname: '/question-bank', search: query ? `?${query}` : '' },
      { replace: true }
    );
  };

  const switchTab = (next: BankTab) => {
    const search = new URLSearchParams();
    if (requestedMode === 'admission') search.set('mode', 'admission');
    if (next === 'subjects') search.set('tab', 'subjects');
    const query = search.toString();
    navigate(
      { pathname: '/question-bank', search: query ? `?${query}` : '' },
      { replace: true }
    );
  };

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate('/dashboard/home');
  };

  if (bankMode.mode === 'neutral') {
    if (stageStatus === 'error' && stage === null) {
      return (
        <div className="min-h-full bg-app px-4 pb-24 pt-3">
          <div className="mx-auto max-w-2xl">
            <HubError message={t('questionBank.hub.loadError')} onRetry={() => void refresh()} />
          </div>
        </div>
      );
    }
    return <HubSkeleton />;
  }

  if (isPending) return <HubSkeleton />;

  return (
    <PullToRefresh onRefresh={() => refetch()}>
      <div ref={pageRef} className="min-h-full bg-app pb-24">
        <div className="mx-auto max-w-2xl px-4 pt-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleBack}
              aria-label={t('questionBank.hub.back')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="text-[17px] font-extrabold text-text-primary">
              {t('questionBank.hub.title')}
            </h1>
            {isFetching && !isPending && (
              <span className="ml-auto text-[11px] font-medium text-text-secondary">
                {t('questionBank.loadingMore')}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() =>
              navigate(hubSearchHref(activeMode ?? 'hsc'), { state: { focusSearch: true } })
            }
            className="mt-2 flex h-11 w-full items-center gap-2 rounded-2xl border border-border-color bg-surface px-3.5 text-left transition-colors active:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <Search className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
            <span className="truncate text-[13px] font-medium text-text-secondary">
              {t('questionBank.hub.searchPlaceholder')}
            </span>
          </button>

          <div
            role="tablist"
            aria-label={t('questionBank.hub.title')}
            className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1"
          >
            {(
              [
                ['institutions', 'questionBank.tab.institutions', Building2],
                ['subjects', 'questionBank.tab.subjects', BookOpen],
              ] as const
            ).map(([value, labelKey, Icon]) => {
              const active = requestedTab === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => switchTab(value)}
                  className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-xl text-[13px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                    active
                      ? 'bg-card-bg text-primary shadow-sm'
                      : 'text-text-secondary'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {t(labelKey)}
                </button>
              );
            })}
          </div>

          {bankMode.canSwitchLevel && (
            <div
              role="tablist"
              aria-label={t('questionBank.level')}
              className="mt-2 grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1"
            >
              {(['hsc', 'admission'] as const).map((value) => {
                const active = (activeMode ?? 'hsc') === value;
                return (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchMode(value)}
                    className={`h-10 rounded-xl text-[12px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-text-secondary'
                    }`}
                  >
                    {value === 'hsc'
                      ? t('questionBank.levelHsc')
                      : t('questionBank.levelAdmission')}
                  </button>
                );
              })}
            </div>
          )}

          {isError ? (
            <div className="mt-4">
              <HubError
                message={t('questionBank.hub.loadError')}
                onRetry={() => void refetch()}
              />
            </div>
          ) : requestedTab === 'subjects' ? (
            <SubjectHub payload={payload} level={activeLevel} />
          ) : activeMode === 'hsc' ? (
            <HscInstitutionHub payload={payload} />
          ) : (
            <AdmissionHub payload={payload} />
          )}
        </div>
      </div>
    </PullToRefresh>
  );
}

function HubError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLanguage();

  return (
    <div
      role="alert"
      className="rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center"
    >
      <p className="text-[13px] font-semibold leading-relaxed text-text-primary">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary transition-colors active:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        {t('questionBank.tryAgain')}
      </button>
    </div>
  );
}

function EmptyHub() {
  const { t } = useLanguage();

  return (
    <div className="mt-4 rounded-2xl border border-border-color bg-card-bg px-4 py-8 text-center">
      <p className="text-[13px] font-semibold text-text-primary">
        {t('questionBank.hub.emptyTitle')}
      </p>
      <p className="mt-1.5 text-[12px] leading-relaxed text-text-secondary">
        {t('questionBank.hub.emptyBody')}
      </p>
    </div>
  );
}

/**
 * Admission subjects arrive attached to their goal track. A student without a
 * goal may still hold rows in more than one track, so they are merged by id and
 * the larger count wins instead of printing a subject twice.
 */
function admissionSubjectRows(
  payload: QuestionBankHubPayload
): Array<QuestionBankHubRow & { track: QuestionBankTrack }> {
  const merged = new Map<string, QuestionBankHubRow & { track: QuestionBankTrack }>();

  for (const section of payload.sections) {
    if (section.kind !== 'track') continue;
    for (const row of section.subjects) {
      const existing = merged.get(row.id);
      if (!existing || row.count > existing.count) {
        merged.set(row.id, { ...row, track: section.track });
      }
    }
  }

  return [...merged.values()].sort((a, b) => b.count - a.count);
}

function SubjectHub({
  payload,
  level,
}: {
  payload: QuestionBankHubPayload;
  level: 'hsc' | 'admission';
}) {
  const { t, language } = useLanguage();

  const rows: Array<QuestionBankHubRow & { track?: QuestionBankTrack }> =
    level === 'hsc'
      ? findSection(payload, 'hsc_subjects')?.rows ?? []
      : admissionSubjectRows(payload);

  if (rows.length === 0) return <EmptyHub />;

  return (
    <div className="mt-4 space-y-5">
      <HubSection
        title={t('questionBank.tab.subjects')}
        meta={t('questionBank.hub.subjectMeta', {
          count: localizeDigits(rows.length, language),
        })}
      >
        <HubRowList>
          {rows.map((row) => (
            <HubRow
              key={row.id}
              label={row.labelBn}
              count={row.count}
              href={hubSubjectBrowseHref(row.id, level, row.track ?? null)}
            />
          ))}
        </HubRowList>
      </HubSection>

      <HubRowList>
        <HubRow
          label={t('questionBank.hub.sectionSubjects')}
          hint={t('questionBank.hub.bySubjectHint')}
          href={hubSubjectsHref(level)}
        />
      </HubRowList>
    </div>
  );
}

function HscInstitutionHub({ payload }: { payload: QuestionBankHubPayload }) {
  const { t, language } = useLanguage();

  const boards = findSection(payload, 'hsc_boards');
  const colleges = findSection(payload, 'hsc_colleges');
  const collegeRows = colleges ? hubCollegeRows(colleges.rows) : [];

  const hasAny = (boards?.rows.length ?? 0) > 0 || collegeRows.length > 0;

  return (
    <div className="mt-4 space-y-5">
      {(boards || colleges) && (
        <HubRowList className="border-primary/25 bg-primary/[0.04]">
          <HubRow
            label={t('questionBank.hub.universityPast')}
            hint={t('questionBank.hub.universityPastHint')}
            href={hubAllUniversitiesHref()}
          />
        </HubRowList>
      )}

      {!hasAny && !boards && !colleges && <EmptyHub />}

      {boards && boards.rows.length > 0 && (
        <HubSection
          title={t('questionBank.hub.sectionBoards')}
          meta={t('questionBank.hub.boardMeta', {
            count: localizeDigits(boards.rows.length, language),
          })}
        >
          <HubRowList>
            {boards.rows.map((row) => (
              <HubRow
                key={row.id}
                label={row.labelBn}
                count={row.count}
                href={hubInstitutionHref(row.id)}
              />
            ))}
          </HubRowList>
        </HubSection>
      )}

      {colleges && collegeRows.length > 0 && (
        <HubSection
          title={t('questionBank.hub.sectionColleges')}
          meta={t('questionBank.hub.collegeMeta', {
            count: localizeDigits(colleges.rows.length, language),
          })}
        >
          <HubRowList>
            {collegeRows.map((row) => (
              <HubRow
                key={row.id}
                label={row.labelBn}
                count={row.count}
                href={hubInstitutionHref(row.id)}
              />
            ))}
            {hasMoreColleges(colleges.rows) && (
              <HubRow
                label={t('questionBank.hub.allColleges', {
                  count: localizeDigits(colleges.rows.length, language),
                })}
                href={hubAllCollegesHref()}
              />
            )}
          </HubRowList>
        </HubSection>
      )}
    </div>
  );
}

function AdmissionHub({ payload }: { payload: QuestionBankHubPayload }) {
  const { t, language } = useLanguage();

  const allAdmission = findSection(payload, 'all_admission');
  const tracks = payload.sections.filter(
    (section): section is Extract<typeof section, { kind: 'track' }> =>
      section.kind === 'track'
  );

  if (tracks.length === 0) return <EmptyHub />;

  return (
    <div className="mt-4 space-y-5">
      {allAdmission && (
        <HubRowList className="border-primary/25 bg-primary/[0.04]">
          <HubRow
            label={t('questionBank.hub.allAdmission')}
            count={allAdmission.count}
            href={hubAllAdmissionHref()}
          />
        </HubRowList>
      )}

      {tracks.map((section) =>
        section.primary ? (
          <GoalTrackCard key={section.track} section={section} />
        ) : section.track === 'varsity' ? (
          <HubSection
            key={section.track}
            title={t(trackLabelKey('varsity'))}
            meta={t('questionBank.hub.questionMeta', {
              count: localizeDigits(section.count, language),
            })}
          >
            <HubRowList>
              {hubUniversityRows(section.universities).map((row) => (
                <HubRow
                  key={row.id}
                  label={row.labelBn}
                  count={row.count}
                  href={hubUniversityPageHref(row.id)}
                />
              ))}
              {section.universityTotal > hubUniversityRows(section.universities).length && (
                <HubRow
                  label={t('questionBank.hub.allUniversities', {
                    count: localizeDigits(section.universityTotal, language),
                  })}
                  href={hubAllUniversitiesHref()}
                />
              )}
            </HubRowList>
          </HubSection>
        ) : (
          <HubRowList key={section.track}>
            <HubRow
              label={t(trackLabelKey(section.track))}
              count={section.count}
              href={hubTrackHref(section.track)}
            />
          </HubRowList>
        )
      )}
    </div>
  );
}

function GoalTrackCard({
  section,
}: {
  section: Extract<QuestionBankHubPayload['sections'][number], { kind: 'track' }>;
}) {
  const { t, language } = useLanguage();
  const title = t(trackLabelKey(section.track));
  const countLabel = localizeDigits(section.count, language);

  return (
    <section className="rounded-[22px] border border-primary/25 bg-primary/[0.05] p-3.5">
      <header className="flex items-start justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-primary">
            {t('questionBank.hub.goalKicker')}
          </p>
          <h2 className="mt-0.5 truncate text-[18px] font-extrabold leading-snug text-text-primary">
            {title}
          </h2>
        </div>
        <span className="shrink-0 pt-3 text-[12px] font-bold tabular-nums text-text-secondary">
          {t('questionBank.hub.questionMeta', { count: countLabel })}
        </span>
      </header>

      {section.count === 0 ? (
        <div className="mt-3 rounded-2xl bg-card-bg p-4">
          <p className="text-[13px] font-semibold text-text-primary">
            {t('questionBank.hub.goalEmptyTitle')}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-text-secondary">
            {t('questionBank.hub.goalEmptyBody')}
          </p>
          <Link
            to={hubAllAdmissionHref()}
            className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-[12.5px] font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            {t('questionBank.hub.seeAllAdmission')}
          </Link>
        </div>
      ) : (
        <div className="mt-3 space-y-2">
          {section.track === 'varsity' ? (
            <HubRowList>
              {hubUniversityRows(section.universities).map((row) => (
                <HubRow
                  key={row.id}
                  label={row.labelBn}
                  count={row.count}
                  href={hubUniversityPageHref(row.id)}
                />
              ))}
              {section.universityTotal > hubUniversityRows(section.universities).length && (
                <HubRow
                  label={t('questionBank.hub.allUniversities', {
                    count: localizeDigits(section.universityTotal, language),
                  })}
                  href={hubAllUniversitiesHref()}
                />
              )}
            </HubRowList>
          ) : (
            <HubRowList>
              <HubRow
                label={t('questionBank.hub.openTrack', { track: title })}
                count={section.count}
                href={hubTrackHref(section.track)}
              />
            </HubRowList>
          )}

          {section.subjects.length > 0 && (
            <HubRowList>
              <HubRow
                label={t('questionBank.hub.bySubject')}
                hint={t('questionBank.hub.bySubjectHint')}
                href={hubSubjectsHref('admission')}
              />
            </HubRowList>
          )}

          {isThinTrack(section.count) && (
            <p className="px-1 text-[11px] font-medium leading-relaxed text-text-secondary">
              {t('questionBank.hub.comingSoon')}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
