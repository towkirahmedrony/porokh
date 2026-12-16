import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Briefcase,
  CalendarDays,
  Check,
  ChevronRight,
  Cog,
  FlaskConical,
  Globe2,
  GraduationCap,
  Landmark,
  Loader2,
  Stethoscope,
  type LucideIcon,
} from 'lucide-react';

import { supabase } from '@/shared/lib/supabase';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  isValidUsername,
  normalizeUsername,
} from '@/features/auth/utils/username';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits, type AppMessageKey } from '@/shared/i18n/messages';
import {
  STUDY_GOALS,
  goalLabel,
  isAdmissionGoal,
  isStudyGoal,
} from '@/shared/lib/academic';
import { useStage } from '@/features/stage/hooks/useStage';
import { useHscBatches } from '@/features/profile/hooks/useHscBatches';
import {
  HSC_GROUP_OPTIONS,
  isKnownHscBatch,
  isKnownHscGroup,
} from '@/features/profile/utils/academicProfile';
import { useUsernameAvailability } from '../hooks/useUsernameAvailability';
import {
  ONBOARDING_STEPS,
  buildCompleteOnboardingParams,
  buildOnboardingDraft,
  buildUsernameCandidate,
  mapCompleteOnboardingError,
  randomUsernameSuffix,
  resolveOnboardingFullName,
  type OnboardingDraft,
} from '../utils/onboarding';
import {
  clearOnboardingDraft,
  loadOnboardingDraft,
  saveOnboardingDraft,
} from '../utils/onboardingDraft';

const GOAL_ICONS: Record<string, LucideIcon> = {
  medical: Stethoscope,
  engineering: Cog,
  varsity: Landmark,
};

const GROUP_ICONS: Record<string, LucideIcon> = {
  science: FlaskConical,
  humanities: Globe2,
  business_studies: Briefcase,
};

/** How many times a taken auto-generated username may be regenerated. */
const MAX_USERNAME_REGENERATIONS = 5;

type OptionCardProps = {
  icon: LucideIcon;
  label: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: () => void;
};

/**
 * One answer to the current question: icon tile, label, and a trailing
 * affordance (check when chosen, chevron otherwise). Single-select steps
 * advance on tap, so the card is the whole interaction.
 */
const OptionCard = ({ icon: Icon, label, selected, disabled, onSelect }: OptionCardProps) => (
  <button
    type="button"
    aria-pressed={selected}
    disabled={disabled}
    onClick={onSelect}
    className={`flex min-h-[64px] w-full items-center gap-3.5 rounded-3xl border px-4 py-3 text-left transition-all duration-150 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-60 ${
      selected
        ? 'border-primary bg-primary/10'
        : 'border-border-color bg-surface hover:bg-surface-elevated'
    }`}
  >
    <span
      aria-hidden="true"
      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
        selected ? 'bg-primary text-primary-foreground' : 'bg-primary/10 text-primary'
      }`}
    >
      <Icon className="h-5 w-5" strokeWidth={2} />
    </span>
    <span className="flex-1 text-base font-semibold leading-6 text-text-primary">
      {label}
    </span>
    {selected ? (
      <span
        aria-hidden="true"
        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
      >
        <Check className="h-3.5 w-3.5" strokeWidth={3} />
      </span>
    ) : (
      <ChevronRight
        aria-hidden="true"
        className="h-5 w-5 shrink-0 text-text-secondary"
      />
    )}
  </button>
);

const metadataString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export default function Onboarding() {
  const navigate = useNavigate();
  const { user, updateUserProfile } = useAuth();
  const { language, t } = useLanguage();
  const { refresh: refreshStage } = useStage();
  const userId = user?.id;
  const completedRef = useRef(false);
  const {
    batches,
    isLoading: batchesLoading,
    isError: batchesError,
    refetch: reloadBatches,
  } = useHscBatches();

  const [draft, setDraft] = useState<OnboardingDraft>(() => {
    const saved = userId ? loadOnboardingDraft(userId) : null;
    const metadata = user?.user_metadata ?? {};
    // No name step: the display name comes from the profile row, then the
    // Google account metadata, then the email prefix. The username is
    // generated once here and persisted in the draft, so reloads keep the
    // same candidate instead of minting a new one every visit.
    const resolvedName = resolveOnboardingFullName({
      profileFullName: user?.full_name,
      metadataFullName: metadataString(metadata.full_name),
      metadataName: metadataString(metadata.name),
      email: user?.email,
    });
    // A legacy profile username that fails today's format rules is not
    // kept: buildOnboardingDraft would regenerate over it anyway, and
    // treating it as "has username" would block that regeneration.
    const rawProfileUsername = normalizeUsername(user?.username ?? '');
    const profileUsername = isValidUsername(rawProfileUsername)
      ? rawProfileUsername
      : '';

    return buildOnboardingDraft(saved, {
      fullName: resolvedName || t('onboarding.studentFallback'),
      username:
        profileUsername ||
        buildUsernameCandidate(resolvedName, user?.email, randomUsernameSuffix()),
      studyGoal: isStudyGoal(user?.study_goal) ? user.study_goal : 'hsc',
      hscBatch: user?.hsc_batch ?? '',
      hscGroup: user?.hsc_group ?? '',
      admissionTargets: user?.admission_targets ?? [],
      otherAdmissionTarget: user?.other_admission_target ?? '',
    });
  });
  const [error, setError] = useState<AppMessageKey | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // A username already on the profile row belongs to the user and is never
  // regenerated; only a generated candidate is disposable. Captured once:
  // later profile refreshes must not flip this mid-flow.
  const hasProfileUsernameRef = useRef(
    isValidUsername(normalizeUsername(user?.username ?? ''))
  );
  const hasProfileUsername = hasProfileUsernameRef.current;
  const regenerationsRef = useRef(0);

  const step = draft.step;
  // Medical and engineering are science-group goals: their flow never asks for
  // the group, so the batch page sits one step back from the group page.
  const skipsGroupStep =
    draft.studyGoal === 'medical' || draft.studyGoal === 'engineering';
  const username = normalizeUsername(draft.username);
  const availability = useUsernameAvailability(username, true, user?.username);

  useEffect(() => {
    if (!userId || completedRef.current) return;
    saveOnboardingDraft(userId, draft);
  }, [draft, userId]);

  // Silent retry: a taken generated candidate is replaced before the user
  // ever hears about it. Bounded so a broken availability RPC cannot spin.
  useEffect(() => {
    if (hasProfileUsername || completedRef.current) return;
    if (availability.status !== 'taken' || availability.value !== username) return;
    if (regenerationsRef.current >= MAX_USERNAME_REGENERATIONS) return;

    regenerationsRef.current += 1;
    setDraft((prev) => ({
      ...prev,
      username: buildUsernameCandidate(prev.fullName, user?.email, randomUsernameSuffix()),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availability.status, availability.value, username, hasProfileUsername]);

  const updateDraft = (patch: Partial<OnboardingDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
  };

  const complete = async () => {
    if (!userId) {
      setError('onboarding.sessionExpired');
      return;
    }

    setIsSaving(true);
    setError(null);

    // The RPC is the last line of defence for the auto-generated username:
    // if it still reports taken (race with the availability check), mint a
    // fresh candidate and retry instead of failing the whole signup.
    let attemptDraft = draft;

    for (let attempt = 0; attempt <= MAX_USERNAME_REGENERATIONS; attempt += 1) {
      const params = buildCompleteOnboardingParams(attemptDraft);

      try {
        const { error: rpcError } = await supabase.rpc('complete_onboarding', params);

        if (!rpcError) {
          completedRef.current = true;
          clearOnboardingDraft(userId);
          updateUserProfile(userId, {
            full_name: params.p_full_name,
            username: params.p_username,
            study_goal: params.p_study_goal,
            hsc_batch: params.p_hsc_batch,
            hsc_group: params.p_hsc_group,
            admission_targets: params.p_admission_targets,
            other_admission_target: params.p_other_admission_target,
            onboarding_completed_at: new Date().toISOString(),
          });
          // A student whose exam already ended must meet the goal gate on the very
          // next screen, not after the next cold start.
          void refreshStage();
          navigate('/dashboard/home', { replace: true });
          return;
        }

        const key = mapCompleteOnboardingError(rpcError);

        if (
          key === 'onboarding.usernameTaken' &&
          !hasProfileUsername &&
          attempt < MAX_USERNAME_REGENERATIONS
        ) {
          attemptDraft = {
            ...attemptDraft,
            username: buildUsernameCandidate(
              attemptDraft.fullName,
              user?.email,
              randomUsernameSuffix()
            ),
          };
          setDraft(attemptDraft);
          continue;
        }

        setIsSaving(false);
        setError(key);
        return;
      } catch {
        setIsSaving(false);
        setError('onboarding.saveFailed');
        return;
      }
    }
  };

  const finishOnboarding = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!isKnownHscBatch(draft.hscBatch)) {
      setError('academic.batchRequired');
      return;
    }
    if (!isKnownHscGroup(draft.hscGroup)) {
      setError('academic.groupRequired');
      return;
    }

    void complete();
  };

  const stepLabel = t('onboarding.stepLabel', {
    current: localizeDigits(step, language),
    total: localizeDigits(ONBOARDING_STEPS.length, language),
  });

  const errorAlert = error && (
    <div
      role="alert"
      aria-live="polite"
      className="mt-6 flex items-start gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2.5 text-sm text-accent"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="font-medium leading-5">{t(error)}</p>
    </div>
  );

  // Safety net: a completed user never sees the form even when /onboarding is
  // opened directly (deep link, back button, restored Capacitor URL).
  if (user?.onboarding_completed_at) {
    return <Navigate to="/dashboard/home" replace />;
  }

  return (
    <div className="min-h-screen w-full bg-app text-text-primary">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col">
        <header className="px-4 pb-4 pt-5">
          <div className="flex items-center justify-between">
            {step > 1 ? (
              <button
                type="button"
                onClick={() =>
                  updateDraft({
                    step: (step === 3 && skipsGroupStep
                      ? 1
                      : step - 1) as OnboardingDraft['step'],
                  })
                }
                disabled={isSaving}
                className="-ml-2 rounded-full p-2 text-text-primary transition-colors hover:bg-surface-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:opacity-50"
                aria-label={t('onboarding.back')}
              >
                <ArrowLeft className="h-5 w-5" aria-hidden="true" />
              </button>
            ) : (
              <span className="h-9 w-9" aria-hidden="true" />
            )}

            <span className="font-['Noto_Sans_Bengali'] text-sm font-semibold text-text-secondary">
              {stepLabel}
            </span>
          </div>

          <div className="mt-3 flex gap-2" aria-hidden="true">
            {ONBOARDING_STEPS.map((stepNumber) => (
              <span
                key={stepNumber}
                className={`h-1.5 flex-1 rounded-full ${
                  stepNumber <= step ? 'bg-primary' : 'bg-border-color'
                }`}
              />
            ))}
          </div>
        </header>

        {step === 1 ? (
          <main key="step-1" className="flex-1 px-4 pb-10 pt-2">
            <h1 className="text-2xl font-bold tracking-tight">
              {t('onboarding.askGoal')}
            </h1>

            <div className="mt-7 space-y-3">
              {STUDY_GOALS.filter(isAdmissionGoal).map((goal) => (
                <OptionCard
                  key={goal}
                  icon={GOAL_ICONS[goal] ?? GraduationCap}
                  label={goalLabel(goal, language)}
                  selected={draft.studyGoal === goal}
                  disabled={isSaving}
                  onSelect={() =>
                    updateDraft(
                      goal === 'varsity'
                        ? { studyGoal: goal, step: 2 }
                        : { studyGoal: goal, hscGroup: 'science', step: 3 }
                    )
                  }
                />
              ))}
            </div>
          </main>
        ) : step === 2 ? (
          <main key="step-2" className="flex-1 px-4 pb-10 pt-2">
            <h1 className="text-2xl font-bold tracking-tight">
              {t('onboarding.askGroup')}
            </h1>

            <div className="mt-7 space-y-3">
              {HSC_GROUP_OPTIONS.map((option) => (
                <OptionCard
                  key={option.value}
                  icon={GROUP_ICONS[option.value] ?? GraduationCap}
                  label={t(option.labelKey)}
                  selected={draft.hscGroup === option.value}
                  disabled={isSaving}
                  onSelect={() => updateDraft({ hscGroup: option.value, step: 3 })}
                />
              ))}
            </div>

            {errorAlert}
          </main>
        ) : (
          <main key="step-3" className="flex-1 px-4 pb-10 pt-2">
            <h1 className="text-2xl font-bold tracking-tight">
              {t('onboarding.askBatch')}
            </h1>
            <p className="mt-1.5 text-[15px] leading-6 text-text-secondary">
              {t('academic.hscBatchHint')}
            </p>

            <form onSubmit={finishOnboarding} className="mt-7" noValidate>
              {batchesLoading ? (
                <p className="flex items-center gap-2 text-sm text-text-secondary">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {t('academic.hscBatchLoading')}
                </p>
              ) : batchesError ? (
                <button
                  type="button"
                  onClick={reloadBatches}
                  className="text-sm font-semibold text-primary underline underline-offset-2"
                >
                  {t('academic.hscBatchLoadError')}
                </button>
              ) : batches.length === 0 ? (
                <p className="text-sm leading-6 text-text-secondary">
                  {t('onboarding.noBatches')}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {batches.map((batch) => {
                    const selected = draft.hscBatch === batch;
                    return (
                      <button
                        key={batch}
                        type="button"
                        aria-pressed={selected}
                        disabled={isSaving}
                        onClick={() => updateDraft({ hscBatch: batch })}
                        className={`flex min-h-[56px] items-center justify-center gap-2 rounded-2xl border px-3 py-3 text-base font-semibold transition-all active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-60 ${
                          selected
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border-color bg-surface text-text-primary hover:bg-surface-elevated'
                        }`}
                      >
                        <CalendarDays
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 ${selected ? 'text-primary' : 'text-text-secondary'}`}
                        />
                        {localizeDigits(batch, language)}
                        {selected && (
                          <Check aria-hidden="true" className="h-4 w-4 shrink-0" strokeWidth={3} />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {errorAlert}

              <button
                type="submit"
                disabled={isSaving}
                className="mt-8 flex w-full items-center justify-center gap-2 rounded-full bg-primary px-4 py-3.5 text-lg font-bold text-primary-foreground transition-all duration-200 hover:opacity-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-70"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                    <span>{t('onboarding.saving')}</span>
                  </>
                ) : (
                  t('onboarding.finish')
                )}
              </button>
            </form>
          </main>
        )}
      </div>
    </div>
  );
}
