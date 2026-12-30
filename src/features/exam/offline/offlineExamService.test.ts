import test from 'node:test';
import assert from 'node:assert/strict';

import { MemoryOfflineExamStorage } from './storage.ts';
import { evaluateActivationGate } from '../../app-update/activationGate.ts';
import {
  classifySyncError,
  computeRemainingSeconds,
  isAttemptExpired,
  loadPreparedExamForStart,
  markAttemptSubmitted,
  offlineExamKey,
  prepareExamForOffline,
  queueOfflineSubmission,
  recoverOfflineAttempt,
  reconcileFinalizedAttempts,
  type SaveAttemptAnswers,
  saveOfflineAnswer,
  syncPendingSubmissions,
  validatePreparedExam,
  type OfflineExamApi,
  type StartedAttempt,
  type SubmitOutcome,
  type SubmitPayload,
} from './offlineExamService.ts';
import type { ExamAttemptRecord, PreparedExamRecord } from './types.ts';

const NOW = Date.parse('2026-10-26T10:00:00.000Z');
const STARTED = '2026-10-26T10:00:00.000Z';
const DEADLINE = '2026-10-26T10:20:00.000Z'; // 20 minutes

const question = (id: string) => ({
  id,
  text_en: `Question ${id}`,
  options: [
    { id: `${id}:a`, text_en: 'A' },
    { id: `${id}:b`, text_en: 'B' },
  ],
});

const attempt: StartedAttempt = {
  id: 'attempt-1',
  exam_id: 'exam-1',
  kind: 'exam',
  started_at: STARTED,
  deadline_at: DEADLINE,
  seconds_remaining: 1200,
  question_ids: ['q1', 'q2'],
};

const api: OfflineExamApi = {
  startAttempt: async () => attempt,
  getAttemptQuestions: async () => ({
    attempt_id: 'attempt-1',
    exam_id: 'exam-1',
    started_at: STARTED,
    deadline_at: DEADLINE,
    server_time: STARTED,
    questions: [question('q1'), question('q2')],
  }),
};

const preparedExam = (overrides: Partial<PreparedExamRecord> = {}): PreparedExamRecord => ({
  key: offlineExamKey('exam-1', 'attempt-1'),
  examId: 'exam-1',
  attemptId: 'attempt-1',
  kind: 'exam',
  title: 'Model Test',
  durationSeconds: 1200,
  startedAt: STARTED,
  deadlineAt: DEADLINE,
  questionIds: ['q1', 'q2'],
  questions: [question('q1'), question('q2')],
  schemaVersion: 1,
  preparedAt: STARTED,
  userId: 'u1',
  ...overrides,
});

test('preparing an exam online persists the complete dataset', async () => {
  const storage = new MemoryOfflineExamStorage();
  const prepared = await prepareExamForOffline(
    { userId: 'u1', examId: 'exam-1', nowMs: NOW },
    api,
    storage
  );

  assert.equal(prepared.attemptId, 'attempt-1');
  assert.equal(prepared.questions.length, 2);
  assert.equal(prepared.questionIds.length, 2);
  assert.equal(prepared.schemaVersion, 1);

  const stored = await storage.getPreparedExam(offlineExamKey('exam-1', 'attempt-1'));
  assert.equal(stored?.attemptId, 'attempt-1');

  // The server attempt is mirrored so the OTA gate blocks until resolved.
  const attempts = await storage.listAttemptsForUser('u1');
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].status, 'in_progress');
});

test('an incomplete download is rejected before being marked ready', async () => {
  const badApi: OfflineExamApi = {
    startAttempt: async () => attempt,
    getAttemptQuestions: async () => ({
      attempt_id: 'attempt-1',
      exam_id: 'exam-1',
      started_at: STARTED,
      deadline_at: DEADLINE,
      server_time: STARTED,
      questions: [question('q1')], // missing q2
    }),
  };

  const storage = new MemoryOfflineExamStorage();
  await assert.rejects(
    () =>
      prepareExamForOffline(
        { userId: 'u1', examId: 'exam-1', nowMs: NOW },
        badApi,
        storage
      ),
    /not complete/
  );

  assert.equal(await storage.getPreparedExam(offlineExamKey('exam-1', 'attempt-1')), null);
});

test('a prepared exam validates and can be started offline', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putPreparedExam(preparedExam());

  const result = await loadPreparedExamForStart('u1', 'exam-1', storage, NOW);
  assert.equal(result.ok, true);
});

test('a missing prepared exam cannot be started offline', async () => {
  const storage = new MemoryOfflineExamStorage();
  const result = await loadPreparedExamForStart('u1', 'exam-1', storage, NOW);
  assert.deepEqual(result, { ok: false, reason: 'missing' });
});

test('an expired prepared exam cannot be started offline', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putPreparedExam(
    preparedExam({
      deadlineAt: '2026-10-26T09:59:00.000Z',
    })
  );

  const result = await loadPreparedExamForStart('u1', 'exam-1', storage, NOW);
  assert.deepEqual(result, { ok: false, reason: 'expired' });
});

test('schema mismatch and corrupted records fail closed', () => {
  assert.deepEqual(validatePreparedExam(preparedExam({ schemaVersion: 2 }), NOW), {
    ok: false,
    reason: 'schema_incompatible',
  });

  assert.deepEqual(
    validatePreparedExam(
      preparedExam({ questions: [question('q1'), question('qX')] }),
      NOW
    ),
    { ok: false, reason: 'corrupted' }
  );

  assert.deepEqual(
    validatePreparedExam(preparedExam({ questions: [] }), NOW),
    { ok: false, reason: 'incomplete' }
  );
});

test('remaining time is restored from the deadline, never reset', () => {
  assert.equal(computeRemainingSeconds(DEADLINE, NOW), 1200);
  assert.equal(computeRemainingSeconds(DEADLINE, NOW + 600_000), 600);
  assert.equal(isAttemptExpired(DEADLINE, NOW + 1_200_000), true);
  assert.equal(isAttemptExpired(null, NOW), false);
});

test('answers persist durably and stale writes never overwrite newer ones', async () => {
  const storage = new MemoryOfflineExamStorage();

  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'B', storage, NOW + 1);

  const answers = await storage.getAnswers('attempt-1');
  assert.equal(answers.length, 1);
  assert.equal(answers[0].value, 'B');
  assert.equal(answers[0].status, 'pending');
  assert.equal(answers[0].revision, 2);

  // A stale replay must not revert to an older value.
  await storage.putAnswerIfNewer({ ...answers[0], value: 'A', revision: 1 });
  const after = await storage.getAnswers('attempt-1');
  assert.equal(after[0].value, 'B');
});

test('recovery rehydrates the attempt and answers after a restart', async () => {
  const storage = new MemoryOfflineExamStorage();
  const prepared = await prepareExamForOffline(
    { userId: 'u1', examId: 'exam-1', nowMs: NOW },
    api,
    storage
  );
  await saveOfflineAnswer('u1', prepared.attemptId, 'q1', 'A', storage, NOW);

  const recovered = await recoverOfflineAttempt('u1', 'attempt-1', storage);
  assert.equal(recovered.attempt?.status, 'in_progress');
  assert.equal(recovered.answers.length, 1);
  assert.equal(recovered.answers[0].value, 'A');
});

test('a queued submission survives a restart and syncs idempotently', async () => {
  const storage = new MemoryOfflineExamStorage();
  await prepareExamForOffline({ userId: 'u1', examId: 'exam-1', nowMs: NOW }, api, storage);
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);
  await queueOfflineSubmission('u1', 'attempt-1', { q1: 'A' }, ['q1', 'q2'], storage, NOW);

  let calls: SubmitPayload[] = [];
  const submit = async (payload: SubmitPayload): Promise<SubmitOutcome> => {
    calls.push(payload);
    return { resultId: 'result-1', duplicate: false };
  };

  // First sync confirms.
  const first = await syncPendingSubmissions('u1', submit, storage, NOW + 1);
  assert.equal(first.length, 1);
  assert.equal(first[0].outcome, 'confirmed');

  // A simulated restart (fresh storage object is not possible with a singleton;
  // the memory store is re-read) plus a second sync must not re-submit.
  const before = calls.length;
  const second = await syncPendingSubmissions('u1', submit, storage, NOW + 2);
  assert.equal(second.length, 0, 'confirmed submissions are not re-synced');
  assert.equal(calls.length, before);

  const submission = await storage.getSubmission('attempt-1');
  assert.equal(submission?.status, 'confirmed');
  const attempt = await storage.getAttempt('attempt-1');
  assert.equal(attempt?.status, 'submitted');
});

test('a network failure defers the submission with bounded backoff and retries later', async () => {
  const storage = new MemoryOfflineExamStorage();
  await queueOfflineSubmission('u1', 'attempt-1', { q1: 'A' }, ['q1'], storage, NOW);

  let fail = true;
  const submit = async (): Promise<SubmitOutcome> => {
    if (fail) throw new Error('network down');
    return { resultId: 'result-1', duplicate: false };
  };

  const first = await syncPendingSubmissions('u1', submit, storage, NOW + 1);
  assert.equal(first[0].outcome, 'deferred');

  const pending = await storage.getSubmission('attempt-1');
  assert.equal(pending?.status, 'pending');
  assert.ok((pending?.nextAttemptAt ?? 0) > NOW + 1, 'backoff is in the future');
  assert.equal(pending?.attempts, 1);

  fail = false;
  const later = await syncPendingSubmissions('u1', submit, storage, NOW + 60_000);
  assert.equal(later[0].outcome, 'confirmed');
});

test('a terminal client error marks the submission failed, without discarding it, and never retries it', async () => {
  const storage = new MemoryOfflineExamStorage();
  await queueOfflineSubmission('u1', 'attempt-1', { q1: 'A' }, ['q1'], storage, NOW);

  let calls = 0;
  const submit = async (): Promise<SubmitOutcome> => {
    calls += 1;
    const error = new Error('Attempt expired') as Error & { response?: { status: number } };
    error.response = { status: 409 };
    throw error;
  };

  const results = await syncPendingSubmissions('u1', submit, storage, NOW + 1);
  assert.equal(results[0].outcome, 'failed');

  const submission = await storage.getSubmission('attempt-1');
  assert.equal(submission?.status, 'failed');
  assert.equal(submission?.resultId, null);
  assert.ok(submission, 'the failed submission is preserved, not deleted');

  // A terminal failure blocks updates: no retry, and no gate reason.
  const again = await syncPendingSubmissions('u1', submit, storage, NOW + 600_000);
  assert.equal(again.length, 0, 'a terminal failure is not retried');
  assert.equal(calls, 1);
  assert.equal((await storage.listPendingWork('u1')).pendingSubmissions, 0);

  const decision = await evaluateActivationGate({
    auth: { state: 'authenticated', userId: 'u1' },
    storage,
    activities: [],
    pathname: '/dashboard/home',
  });
  assert.equal(decision.allowed, true);
});

test('a storage write failure is surfaced, never silently reported as success', async () => {
  const base = new MemoryOfflineExamStorage();
  const failing: typeof base = {
    ...base,
    putAnswerIfNewer: async () => {
      throw new Error('QuotaExceededError');
    },
  } as unknown as typeof base;

  await assert.rejects(() =>
    saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', failing, NOW)
  );
});

test('answers are not counted as synced until the submission is confirmed', async () => {
  const storage = new MemoryOfflineExamStorage();
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  const answers = await storage.getAnswers('attempt-1');
  assert.equal(answers[0].status, 'pending');
});

test('confirmed online submission reconciles stale local answers idempotently', async () => {
  const storage = new MemoryOfflineExamStorage();
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  await markAttemptSubmitted('u1', 'attempt-1', 'result-1', storage, NOW);
  await markAttemptSubmitted('u1', 'attempt-1', 'result-1', storage, NOW + 1);

  const answers = await storage.getAnswers('attempt-1');
  assert.equal(answers[0].status, 'synced');
  assert.equal((await storage.listPendingWork('u1')).pendingAnswers, 0);
});

test("marking an attempt submitted leaves another user's answers pending", async () => {
  const storage = new MemoryOfflineExamStorage();
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);
  await saveOfflineAnswer('u2', 'attempt-1', 'q2', 'B', storage, NOW);

  await markAttemptSubmitted('u1', 'attempt-1', 'result-1', storage, NOW);

  const answers = await storage.getAnswers('attempt-1');
  assert.deepEqual(
    answers.map((answer) => [answer.userId, answer.status]),
    [
      ['u1', 'synced'],
      ['u2', 'pending'],
    ]
  );
});

test('stale answers recover only after the owner-scoped server says finalized', async () => {
  const storage = new MemoryOfflineExamStorage();
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  await reconcileFinalizedAttempts(
    'u1',
    async () => ({ id: 'attempt-1', status: 'in_progress' }),
    storage
  );
  assert.equal((await storage.getAnswers('attempt-1'))[0].status, 'pending');

  await reconcileFinalizedAttempts(
    'u1',
    async () => ({ id: 'attempt-1', status: 'finalized', exam_history_id: 'result-1' }),
    storage
  );
  assert.equal((await storage.getAnswers('attempt-1'))[0].status, 'synced');
});

// ---------------------------------------------------------------------------
// Reconciliation of abandoned attempts
// ---------------------------------------------------------------------------

const withStatus = (status: number): Error & { response: { status: number } } => {
  const error = new Error(`HTTP ${status}`) as Error & {
    response: { status: number };
  };
  error.response = { status };
  return error;
};

const attemptRecord = (
  overrides: Partial<ExamAttemptRecord> = {}
): ExamAttemptRecord => ({
  key: 'admission:attempt-1',
  userId: 'u1',
  scope: 'admission',
  attemptId: 'attempt-1',
  examId: 'exam-1',
  status: 'in_progress',
  offlinePolicy: 'offline_allowed',
  startedAt: NOW,
  deadlineAt: NOW + 1_200_000,
  serverTimeAtSync: null,
  clientTimeAtSync: null,
  wallHighWaterMs: null,
  secondsRemainingAtSync: null,
  durationSeconds: 1200,
  questionIds: ['q1', 'q2'],
  questionsVersion: null,
  prepared: true,
  currentIndex: 0,
  lastServerUpdatedAt: null,
  lastSyncedAt: null,
  lastSyncError: null,
  syncAttempts: 0,
  nextSyncAt: null,
  submissionId: null,
  createdAt: STARTED,
  updatedAt: STARTED,
  ...overrides,
});

test('pending answers of an in-progress attempt are uploaded and only then synced', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putAttempt(attemptRecord());
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);
  await saveOfflineAnswer('u1', 'attempt-1', 'q2', 'B', storage, NOW);

  const patches: Array<{ answers: Record<string, string>; index: number }> = [];
  const saveAnswers: SaveAttemptAnswers = async (attemptId, answers, index) => {
    assert.equal(attemptId, 'attempt-1');
    patches.push({ answers, index });
  };

  await reconcileFinalizedAttempts(
    'u1',
    async () => ({
      id: 'attempt-1',
      status: 'in_progress',
      // The server already holds an answer this device never stored locally.
      answers_draft: { q3: 'C' },
      current_question_index: 7,
    }),
    storage,
    { saveAnswers, nowMs: NOW + 5 }
  );

  assert.equal(patches.length, 1);
  assert.deepEqual(patches[0].answers, { q1: 'A', q2: 'B', q3: 'C' });
  assert.equal(patches[0].index, 7, 'the server position is preserved');

  const answers = await storage.getAnswers('attempt-1');
  assert.deepEqual(
    answers.map((answer) => [answer.questionId, answer.status]),
    [
      ['q1', 'synced'],
      ['q2', 'synced'],
    ]
  );
  assert.equal((await storage.listPendingWork('u1')).pendingAnswers, 0);
});

test('answers are not marked synced when the upload fails, and retry later', async () => {
  for (const failure of [new Error('network down'), withStatus(401), withStatus(503)]) {
    const storage = new MemoryOfflineExamStorage();
    await storage.putAttempt(attemptRecord());
    await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

    let fail = true;
    const saveAnswers = async () => {
      if (fail) throw failure;
    };
    const lookup = async () => ({ id: 'attempt-1', status: 'in_progress' });

    await reconcileFinalizedAttempts('u1', lookup, storage, {
      saveAnswers,
      nowMs: NOW + 5,
    });

    const stored = await storage.getAnswers('attempt-1');
    assert.equal(stored.length, 1, 'the answer is never dropped');
    assert.equal(stored[0].status, 'pending');
    assert.equal(stored[0].value, 'A');
    assert.equal((await storage.listPendingWork('u1')).pendingAnswers, 1);

    fail = false;
    await reconcileFinalizedAttempts('u1', lookup, storage, {
      saveAnswers,
      nowMs: NOW + 10,
    });
    assert.equal((await storage.getAnswers('attempt-1'))[0].status, 'synced');
  }
});

test('a newer server answer is never overwritten by an older local one', async () => {
  const storage = new MemoryOfflineExamStorage();
  // The device confirmed a server write after this answer was saved.
  await storage.putAttempt(attemptRecord({ lastSyncedAt: new Date(NOW + 60_000).toISOString() }));
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  let patches = 0;
  const saveAnswers = async () => {
    patches += 1;
  };

  await reconcileFinalizedAttempts(
    'u1',
    async () => ({
      id: 'attempt-1',
      status: 'in_progress',
      answers_draft: { q1: 'B' },
    }),
    storage,
    { saveAnswers, nowMs: NOW + 120_000 }
  );

  assert.equal(patches, 0, 'the newer server answer is left alone');
  const answers = await storage.getAnswers('attempt-1');
  assert.equal(answers[0].status, 'synced');
  assert.equal(answers[0].value, 'B', 'the local copy adopts the authoritative value');
});

test('an older local answer cannot overwrite the server even with no local attempt record', async () => {
  const storage = new MemoryOfflineExamStorage();
  // No attempt record at all: nothing proves this local answer is newer.
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);
  await saveOfflineAnswer('u1', 'attempt-1', 'q2', 'B', storage, NOW);

  const patches: Array<Record<string, string>> = [];
  await reconcileFinalizedAttempts(
    'u1',
    async () => ({
      id: 'attempt-1',
      status: 'in_progress',
      // q1 differs from local; q2 is unknown to the server.
      answers_draft: { q1: 'C' },
    }),
    storage,
    {
      saveAnswers: async (_id, answers) => {
        patches.push(answers);
      },
      nowMs: NOW + 1000,
    }
  );

  assert.deepEqual(patches, [{ q1: 'C', q2: 'B' }]);
  const answers = await storage.getAnswers('attempt-1');
  assert.deepEqual(
    answers.map((answer) => [answer.questionId, answer.value, answer.status]),
    [
      ['q1', 'C', 'synced'],
      ['q2', 'B', 'synced'],
    ]
  );
});

test('a local answer saved after the last sync still uploads over the server draft', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putAttempt(attemptRecord({ lastSyncedAt: new Date(NOW - 60_000).toISOString() }));
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'B', storage, NOW);

  const patches: Array<Record<string, string>> = [];
  await reconcileFinalizedAttempts(
    'u1',
    async () => ({
      id: 'attempt-1',
      status: 'in_progress',
      answers_draft: { q1: 'A', q2: 'C' },
    }),
    storage,
    {
      saveAnswers: async (_id, answers) => {
        patches.push(answers);
      },
      nowMs: NOW + 1000,
    }
  );

  assert.deepEqual(patches, [{ q1: 'B', q2: 'C' }]);
});

test('an answer the server already holds is confirmed without another write', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putAttempt(attemptRecord());
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  let patches = 0;
  await reconcileFinalizedAttempts(
    'u1',
    async () => ({ id: 'attempt-1', status: 'in_progress', answers_draft: { q1: 'A' } }),
    storage,
    {
      saveAnswers: async () => {
        patches += 1;
      },
      nowMs: NOW + 1,
    }
  );

  assert.equal(patches, 0);
  assert.equal((await storage.getAnswers('attempt-1'))[0].status, 'synced');
});

test('an expired attempt stops its answers from blocking updates', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putAttempt(attemptRecord());
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  let patches = 0;
  await reconcileFinalizedAttempts(
    'u1',
    async () => ({ id: 'attempt-1', status: 'expired' }),
    storage,
    {
      saveAnswers: async () => {
        patches += 1;
      },
      nowMs: NOW + 1,
    }
  );

  assert.equal(patches, 0, 'a dead attempt is never written to');
  assert.deepEqual(await storage.getAnswers('attempt-1'), []);
  assert.equal((await storage.getAttempt('attempt-1'))?.status, 'expired');
  assert.deepEqual(await storage.listPendingWork('u1'), {
    inProgressAttempts: 0,
    pendingSubmissions: 0,
    pendingAnswers: 0,
  });

  const decision = await evaluateActivationGate({
    auth: { state: 'authenticated', userId: 'u1' },
    storage,
    activities: [],
    pathname: '/dashboard/home',
  });
  assert.equal(decision.allowed, true);
});

test('an attempt the server no longer has stops blocking updates', async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putAttempt(attemptRecord());
  await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

  await reconcileFinalizedAttempts(
    'u1',
    async () => {
      throw withStatus(404);
    },
    storage,
    { saveAnswers: async () => {} }
  );

  assert.deepEqual(await storage.getAnswers('attempt-1'), []);
  assert.equal((await storage.listPendingWork('u1')).pendingAnswers, 0);
  assert.equal((await storage.getAttempt('attempt-1'))?.status, 'expired');
});

test('a network, auth or server failure on the lookup drops nothing', async () => {
  for (const failure of [new Error('network down'), withStatus(401), withStatus(500)]) {
    const storage = new MemoryOfflineExamStorage();
    await storage.putAttempt(attemptRecord());
    await saveOfflineAnswer('u1', 'attempt-1', 'q1', 'A', storage, NOW);

    await reconcileFinalizedAttempts(
      'u1',
      async () => {
        throw failure;
      },
      storage,
      { saveAnswers: async () => {} }
    );

    const answers = await storage.getAnswers('attempt-1');
    assert.equal(answers.length, 1);
    assert.equal(answers[0].status, 'pending');
    assert.equal((await storage.getAttempt('attempt-1'))?.status, 'in_progress');
  }
});

test("another user's answers are never uploaded or deleted", async () => {
  const storage = new MemoryOfflineExamStorage();
  await storage.putAttempt(attemptRecord({ userId: 'u2' }));
  await saveOfflineAnswer('u2', 'attempt-1', 'q1', 'A', storage, NOW);
  await saveOfflineAnswer('u1', 'attempt-1', 'q2', 'B', storage, NOW);

  let patches = 0;
  await reconcileFinalizedAttempts(
    'u1',
    async () => {
      throw withStatus(404);
    },
    storage,
    {
      saveAnswers: async () => {
        patches += 1;
      },
    }
  );

  assert.equal(patches, 0);
  const remaining = await storage.getAnswers('attempt-1');
  assert.deepEqual(
    remaining.map((answer) => [answer.userId, answer.questionId, answer.status]),
    [['u2', 'q1', 'pending']]
  );
});

test('the OTA activation gate blocks while offline work is protected', async () => {
  const storage = new MemoryOfflineExamStorage();
  const prepared = await prepareExamForOffline(
    { userId: 'u1', examId: 'exam-1', nowMs: NOW },
    api,
    storage
  );
  await saveOfflineAnswer('u1', prepared.attemptId, 'q1', 'A', storage, NOW);
  await queueOfflineSubmission(
    'u1',
    prepared.attemptId,
    { q1: 'A' },
    ['q1', 'q2'],
    storage,
    NOW
  );

  const decision = await evaluateActivationGate({
    auth: { state: 'authenticated', userId: 'u1' },
    storage,
    activities: [],
    pathname: '/dashboard/home',
  });

  assert.equal(decision.allowed, false);
  assert.ok(decision.reasons.includes('attempt_unresolved'));
  assert.ok(decision.reasons.includes('submission_pending'));
  assert.ok(decision.reasons.includes('pending_answers'));
});

test('an auth failure during sync is retried, not marked failed', async () => {
  const storage = new MemoryOfflineExamStorage();
  await queueOfflineSubmission('u1', 'attempt-1', { q1: 'A' }, ['q1'], storage, NOW);

  let fail = true;
  const submit = async (): Promise<SubmitOutcome> => {
    if (fail) {
      const error = new Error('Unauthorized') as Error & { response?: { status: number } };
      error.response = { status: 401 };
      throw error;
    }
    return { resultId: 'result-1', duplicate: false };
  };

  const first = await syncPendingSubmissions('u1', submit, storage, NOW + 1);
  assert.equal(first[0].outcome, 'deferred');
  assert.equal((await storage.getSubmission('attempt-1'))?.status, 'pending');

  fail = false;
  const later = await syncPendingSubmissions('u1', submit, storage, NOW + 60_000);
  assert.equal(later[0].outcome, 'confirmed');
});

test('a rate limit respects Retry-After and retries after the server delay', async () => {
  const storage = new MemoryOfflineExamStorage();
  await queueOfflineSubmission('u1', 'attempt-1', { q1: 'A' }, ['q1'], storage, NOW);

  let fail = true;
  const submit = async (): Promise<SubmitOutcome> => {
    if (fail) {
      const error = new Error('Too many requests') as Error & {
        response?: { status: number; headers: Record<string, string> };
      };
      error.response = { status: 429, headers: { 'retry-after': '120' } };
      throw error;
    }
    return { resultId: 'result-1', duplicate: false };
  };

  const first = await syncPendingSubmissions('u1', submit, storage, NOW + 1);
  assert.equal(first[0].outcome, 'deferred');
  const pending = await storage.getSubmission('attempt-1');
  assert.equal(pending?.nextAttemptAt, NOW + 1 + 120_000);

  fail = false;
  const early = await syncPendingSubmissions('u1', submit, storage, NOW + 30_000);
  assert.equal(early[0].outcome, 'deferred');
  const later = await syncPendingSubmissions('u1', submit, storage, NOW + 1 + 120_000);
  assert.equal(later[0].outcome, 'confirmed');
});

test('classification matches each status category', () => {
  const withStatus = (status: number, headers?: Record<string, string>) =>
    classifySyncError({ response: { status, headers } });

  for (const status of [400, 403, 404, 409, 422]) {
    assert.equal(withStatus(status).terminal, true, `${status} is terminal`);
  }
  for (const status of [401, 408, 425, 429, 500, 503]) {
    assert.equal(withStatus(status).terminal, false, `${status} is retryable`);
  }
  assert.equal(classifySyncError(new Error('network')).terminal, false);
  assert.equal(withStatus(429, { 'retry-after': '60' }).retryAfterMs, 60_000);
  assert.equal(withStatus(429).retryAfterMs, null);
});
