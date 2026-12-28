import {
  isValidUsername,
  normalizeUsername,
} from '@/features/auth/utils/username';
import {
  buildAcademicProfileRpcParams,
  isKnownHscGroup,
  normalizeAdmissionTargets,
  type AdmissionTarget,
} from '@/features/profile/utils/academicProfile';
import type { AppMessageKey } from '@/shared/i18n/messages';
import { isStudyGoal } from '@/shared/lib/academic';

export const ONBOARDING_STEPS = [1, 2, 3] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export type OnboardingDraft = {
  step: OnboardingStep;
  fullName: string;
  username: string;
  studyGoal: string;
  hscBatch: string;
  hscGroup: string;
  admissionTargets: AdmissionTarget[];
  otherAdmissionTarget: string;
};

export type CompleteOnboardingParams = {
  p_full_name: string;
  p_username: string;
  /** Never null: an undecided goal is stored as the `hsc` track. */
  p_study_goal: string;
  p_hsc_batch: string;
  p_hsc_group: string;
  p_admission_targets: string[];
  p_other_admission_target: string | undefined;
};

export const EMPTY_ONBOARDING_DRAFT: OnboardingDraft = {
  step: 1,
  fullName: '',
  username: '',
  studyGoal: '',
  hscBatch: '',
  hscGroup: '',
  admissionTargets: [],
  otherAdmissionTarget: '',
};

export const normalizeFullName = (value: string): string =>
  value.trim().replace(/\s+/g, ' ');

/** A usable display name: 2–80 chars after normalisation, matching the RPC. */
const usableName = (value: string | null | undefined): string => {
  const name = normalizeFullName(value ?? '');
  return name.length >= 2 && name.length <= 80 ? name : '';
};

/**
 * Turns an email local-part into a display name: `towkir.rony_99@…` becomes
 * "Towkir Rony". Purely numeric tokens are dropped — they read as a suffix,
 * not a name.
 */
export const prettifyEmailName = (email: string | null | undefined): string => {
  const localPart = (email ?? '').split('@')[0] ?? '';
  const tokens = localPart
    .split(/[^a-zA-Z0-9]+/)
    .filter((token) => token.length > 0 && !/^\d+$/.test(token))
    .map((token) => token.charAt(0).toUpperCase() + token.slice(1).toLowerCase());

  return usableName(tokens.join(' '));
};

export type OnboardingNameSources = {
  /** Name already on the profile row. */
  profileFullName?: string | null;
  /** `user_metadata.full_name` from the provider (Google). */
  metadataFullName?: string | null;
  /** `user_metadata.name` from the provider (Google). */
  metadataName?: string | null;
  email?: string | null;
};

/**
 * The name a brand-new account starts with, without asking the user: the
 * profile row first, then the provider metadata (the name on their Google
 * account), then a prettified email prefix for password accounts. Empty
 * string means nothing usable was found and the caller supplies a fallback.
 */
export const resolveOnboardingFullName = (
  sources: OnboardingNameSources
): string =>
  usableName(sources.profileFullName) ||
  usableName(sources.metadataFullName) ||
  usableName(sources.metadataName) ||
  prettifyEmailName(sources.email);

const slugifyHandle = (value: string): string =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');

/** Random 4-digit suffix for an auto-generated username. */
export const randomUsernameSuffix = (): string =>
  String(Math.floor(1000 + Math.random() * 9000));

/**
 * Builds one auto-generated username candidate: a slug of the display name
 * (or of the email local-part, or "student") plus `_<suffix>`. The result
 * always satisfies `isValidUsername` (3–20 chars, `[a-z0-9_]`). A Bangla
 * display name slugs to nothing, so the email usually provides the base.
 */
export const buildUsernameCandidate = (
  fullName: string,
  email: string | null | undefined,
  suffix: string
): string => {
  const digits = (suffix.match(/\d/g) ?? []).join('').slice(0, 4) || '0001';
  const emailLocal = (email ?? '').split('@')[0] ?? '';
  const base =
    slugifyHandle(fullName) || slugifyHandle(emailLocal) || 'student';
  const maxBaseLength = Math.max(1, 20 - digits.length - 1);
  const trimmedBase = base.slice(0, maxBaseLength).replace(/_+$/g, '') || 's';

  return `${trimmedBase}_${digits}`;
};

export type OnboardingProfileDefaults = {
  fullName: string;
  username: string;
  studyGoal: string;
  hscBatch: string;
  hscGroup: string;
  admissionTargets: string[];
  otherAdmissionTarget: string;
};

/**
 * Draft values win because they hold what the user typed last; fields the
 * draft never had are filled from the existing profile row. Without this a
 * user who once had a profile (e.g. flagged incomplete) retypes their name.
 */
export const buildOnboardingDraft = (
  saved: OnboardingDraft | null,
  profile: OnboardingProfileDefaults
): OnboardingDraft => {
  // Drafts saved by older builds hold user-typed name/username values that
  // may fail today's rules, and the new UI has no field to fix them in.
  // Re-validating here means an unusable saved value falls back to the
  // derived profile value (or a fresh generated username) instead of
  // wedging the submit RPC forever.
  const pickFullName = (): string =>
    usableName(saved?.fullName) || usableName(profile.fullName);
  const pickUsername = (fullName: string): string => {
    const savedUsername = normalizeUsername(saved?.username ?? '');
    if (isValidUsername(savedUsername)) return savedUsername;
    const profileUsername = normalizeUsername(profile.username);
    if (isValidUsername(profileUsername)) return profileUsername;
    return buildUsernameCandidate(fullName, null, randomUsernameSuffix());
  };

  if (!saved) {
    const fullName = pickFullName();
    return {
      ...EMPTY_ONBOARDING_DRAFT,
      ...profile,
      fullName,
      username: pickUsername(fullName),
      admissionTargets: normalizeAdmissionTargets(profile.admissionTargets),
    };
  }

  const studyGoal = saved.studyGoal || profile.studyGoal;
  const skipsGroupStep = studyGoal === 'medical' || studyGoal === 'engineering';
  const hscGroup = skipsGroupStep ? 'science' : saved.hscGroup || profile.hscGroup;
  const fullName = pickFullName();

  const merged: OnboardingDraft = {
    ...saved,
    // A science-only goal never shows the group page: a draft parked on it
    // (old flow) jumps to the batch step, and the group is pinned to science.
    step: skipsGroupStep
      ? saved.step === 1
        ? 1
        : 3
      : saved.step === 3 && !isKnownHscGroup(hscGroup)
        ? 2
        : saved.step,
    fullName,
    username: pickUsername(fullName),
    studyGoal,
    hscBatch: saved.hscBatch || profile.hscBatch,
    hscGroup,
    admissionTargets:
      saved.admissionTargets.length > 0
        ? normalizeAdmissionTargets(saved.admissionTargets)
        : normalizeAdmissionTargets(profile.admissionTargets),
    otherAdmissionTarget:
      saved.otherAdmissionTarget || profile.otherAdmissionTarget,
  };

  return merged;
};

/**
 * `p_class_level` and `p_group` are gone from this payload: the RPC still
 * accepts them so older APKs keep working, but this app stops writing them.
 */
export const buildCompleteOnboardingParams = (
  draft: OnboardingDraft
): CompleteOnboardingParams => ({
  p_full_name: normalizeFullName(draft.fullName),
  p_username: normalizeUsername(draft.username),
  p_study_goal: isStudyGoal(draft.studyGoal) ? draft.studyGoal : 'hsc',
  ...buildAcademicProfileRpcParams({
    hscBatch: draft.hscBatch,
    hscGroup: draft.hscGroup,
    admissionTargets: draft.admissionTargets,
    otherAdmissionTarget: draft.otherAdmissionTarget,
  }),
});

export const mapCompleteOnboardingError = (error: unknown): AppMessageKey => {
  const message = error instanceof Error ? error.message.toLowerCase() : '';

  if (message.includes('username unavailable')) {
    return 'onboarding.usernameTaken';
  }
  if (message.includes('invalid name')) {
    return 'onboarding.nameInvalid';
  }
  if (message.includes('invalid goal')) {
    return 'onboarding.goalInvalid';
  }
  if (message.includes('invalid hsc batch')) {
    return 'academic.batchRequired';
  }
  if (message.includes('invalid hsc group')) {
    return 'academic.groupRequired';
  }
  if (message.includes('invalid admission target')) {
    return 'academic.targetsRequired';
  }
  if (message.includes('invalid other admission target')) {
    return 'academic.otherTooLong';
  }
  if (message.includes('not authenticated')) {
    return 'onboarding.sessionExpired';
  }
  if (message.includes('duplicate key') || message.includes('profiles_username_key')) {
    return 'onboarding.usernameTaken';
  }

  return 'onboarding.saveFailed';
};
