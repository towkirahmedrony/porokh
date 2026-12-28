import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidUsername } from '../../auth/utils/username';
import {
  buildCompleteOnboardingParams,
  buildOnboardingDraft,
  buildUsernameCandidate,
  mapCompleteOnboardingError,
  normalizeFullName,
  prettifyEmailName,
  resolveOnboardingFullName,
} from './onboarding';

const draft = {
  step: 2 as const,
  fullName: '  Towkir   Ahmed ',
  username: ' Towkir_7 ',
  studyGoal: 'engineering',
  hscBatch: '2026',
  hscGroup: 'science' as const,
  admissionTargets: ['engineering' as const],
  otherAdmissionTarget: '',
};

test('the payload normalizes the name, the username and the batch', () => {
  assert.equal(normalizeFullName(draft.fullName), 'Towkir Ahmed');
  assert.deepEqual(buildCompleteOnboardingParams(draft), {
    p_full_name: 'Towkir Ahmed',
    p_username: 'towkir_7',
    p_study_goal: 'engineering',
    p_hsc_batch: '2026',
    p_hsc_group: 'science',
    p_admission_targets: ['engineering'],
    p_other_admission_target: undefined,
  });
});

test('an undecided goal is stored as the hsc track, never as null', () => {
  for (const studyGoal of ['', 'something-else']) {
    assert.equal(
      buildCompleteOnboardingParams({ ...draft, studyGoal }).p_study_goal,
      'hsc'
    );
  }
});

test('class_level and the old group are no longer sent at all', () => {
  const params = buildCompleteOnboardingParams(draft);

  assert.equal('p_class_level' in params, false);
  assert.equal('p_group' in params, false);
});

test('the other admission target is only saved when Other is selected', () => {
  const withoutOther = buildCompleteOnboardingParams({
    ...draft,
    otherAdmissionTarget: 'Pharmacy',
  });
  assert.equal(withoutOther.p_other_admission_target, undefined);

  const withOther = buildCompleteOnboardingParams({
    ...draft,
    admissionTargets: ['medical', 'other'],
    otherAdmissionTarget: '  Pharmacy  ',
  });
  assert.deepEqual(withOther.p_admission_targets, ['medical', 'other']);
  assert.equal(withOther.p_other_admission_target, 'Pharmacy');
});

const profileDefaults = {
  fullName: 'Towkir Ahmed',
  username: 'towkir',
  studyGoal: 'medical',
  hscBatch: '2026',
  hscGroup: 'science',
  admissionTargets: ['medical'],
  otherAdmissionTarget: '',
};

test('an existing profile prefills every onboarding field', () => {
  assert.deepEqual(buildOnboardingDraft(null, profileDefaults), {
    step: 1,
    ...profileDefaults,
  });
});

test('a saved draft keeps what the user typed and fills only its gaps', () => {
  const saved = {
    step: 2 as const,
    fullName: '',
    username: 'towkir',
    studyGoal: 'engineering',
    hscBatch: '',
    hscGroup: '',
    admissionTargets: [],
    otherAdmissionTarget: '',
  };

  assert.deepEqual(buildOnboardingDraft(saved, profileDefaults), {
    // Science-only goals skip the group step, so step 2 lands on the batch page.
    step: 3,
    fullName: 'Towkir Ahmed',
    username: 'towkir',
    studyGoal: 'engineering',
    hscBatch: '2026',
    hscGroup: 'science',
    admissionTargets: ['medical'],
    otherAdmissionTarget: '',
  });
});

test('a saved draft with an unusable name or username is re-derived, not wedged', () => {
  // Drafts from the old typed-input flow can hold values the RPC rejects;
  // the new UI has no field to fix them, so the merge must fall back.
  const saved = {
    step: 3 as const,
    fullName: 'A',
    username: 'no way!!',
    studyGoal: 'varsity',
    hscBatch: '2026',
    hscGroup: '',
    admissionTargets: ['medical' as const],
    otherAdmissionTarget: '',
  };
  const merged = buildOnboardingDraft(saved, {
    ...profileDefaults,
    username: 'also invalid!!',
    hscGroup: '',
  });

  assert.equal(merged.fullName, 'Towkir Ahmed');
  assert.equal(isValidUsername(merged.username), true, merged.username);
  // Step 3 without a known group goes back to the group step.
  assert.equal(merged.step, 2);
});

test('a science-only goal skips the group step and pins the group to science', () => {
  const saved = {
    step: 2 as const,
    fullName: '',
    username: 'towkir',
    studyGoal: 'medical',
    hscBatch: '',
    hscGroup: 'humanities',
    admissionTargets: [],
    otherAdmissionTarget: '',
  };

  const merged = buildOnboardingDraft(saved, profileDefaults);

  assert.equal(merged.step, 3);
  assert.equal(merged.hscGroup, 'science');
  // Step 1 stays step 1: the goal page is still the first page.
  assert.equal(buildOnboardingDraft({ ...saved, step: 1 }, profileDefaults).step, 1);
  // A draft already parked on the batch step resumes there, group still pinned.
  const resumed = buildOnboardingDraft({ ...saved, step: 3 }, profileDefaults);
  assert.equal(resumed.step, 3);
  assert.equal(resumed.hscGroup, 'science');
});

test('the display name prefers the profile row, then Google metadata, then the email', () => {
  assert.equal(
    resolveOnboardingFullName({
      profileFullName: 'Profile Name',
      metadataFullName: 'Google Name',
      metadataName: 'Other Name',
      email: 'towkir.rony@gmail.com',
    }),
    'Profile Name'
  );
  assert.equal(
    resolveOnboardingFullName({
      profileFullName: ' ',
      metadataFullName: '  Google   Name ',
      metadataName: 'Other Name',
      email: 'towkir.rony@gmail.com',
    }),
    'Google Name'
  );
  assert.equal(
    resolveOnboardingFullName({
      metadataName: 'Metadata Name',
      email: 'towkir.rony@gmail.com',
    }),
    'Metadata Name'
  );
  assert.equal(
    resolveOnboardingFullName({ email: 'towkir.rony_99@gmail.com' }),
    'Towkir Rony'
  );
});

test('unusable names fall through instead of reaching the RPC', () => {
  // One character is below the RPC minimum, so the email name wins.
  assert.equal(
    resolveOnboardingFullName({ profileFullName: 'A', email: 'towkir@gmail.com' }),
    'Towkir'
  );
  assert.equal(resolveOnboardingFullName({}), '');
  assert.equal(resolveOnboardingFullName({ email: '99@gmail.com' }), '');
  assert.equal(prettifyEmailName('TOWKIR.RONY@gmail.com'), 'Towkir Rony');
});

test('an auto-generated username always satisfies the username rules', () => {
  const cases: Array<[string, string | undefined]> = [
    ['Towkir Ahmed', 'towkir@gmail.com'],
    ['তৌকির আহমেদ', 'towkir.rony@gmail.com'],
    ['তৌকির আহমেদ', undefined],
    ['', 'a.b.c@gmail.com'],
    ['A Very Long Display Name Indeed', 'long.name@example.com'],
    ['', undefined],
  ];

  for (const [name, email] of cases) {
    const candidate = buildUsernameCandidate(name, email, '4821');
    assert.equal(isValidUsername(candidate), true, candidate);
    assert.ok(candidate.length <= 20, candidate);
    assert.ok(candidate.endsWith('_4821'), candidate);
  }

  assert.equal(buildUsernameCandidate('Towkir Ahmed', 'x@y.z', '4821'), 'towkir_ahmed_4821');
  assert.equal(buildUsernameCandidate('তৌকির', 'towkir.rony@gmail.com', '4821'), 'towkir_rony_4821');
  assert.equal(buildUsernameCandidate('', undefined, '4821'), 'student_4821');
  assert.equal(buildUsernameCandidate('Towkir', undefined, 'no-digits'), 'towkir_0001');
});

test('RPC exceptions map to friendly onboarding messages', () => {
  assert.equal(mapCompleteOnboardingError(new Error('username unavailable')), 'onboarding.usernameTaken');
  assert.equal(mapCompleteOnboardingError(new Error('invalid name')), 'onboarding.nameInvalid');
  assert.equal(mapCompleteOnboardingError(new Error('invalid goal')), 'onboarding.goalInvalid');
  assert.equal(mapCompleteOnboardingError(new Error('not authenticated')), 'onboarding.sessionExpired');
  assert.equal(mapCompleteOnboardingError(new Error('boom')), 'onboarding.saveFailed');
});
