import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import MathDisplay from '@/shared/components/content/MathDisplay';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { getOfflineContentStore } from '../store';
import { gradePaper, saveOfflineAnswer, startOfflineAttempt, submitOfflineAttemptLocally } from '../offlineAttempt';
import type { OfflineAttemptRecord, OfflinePaperRecord } from '../types';
import {
  requestExamExitConfirmation,
  useExamProtection,
} from '@/app/navigation/ExamExitGuard';

/**
 * Turns one downloaded paper into an exam the student can take with no
 * connection.
 *
 * Timer from the paper's own duration, negative marking from its own value,
 * every answer saved the moment it is tapped, and the answer key revealed only
 * after submission. The attempt is graded locally so a result is available
 * offline; the server re-grades it when the device is back online.
 */
const OfflineExamPage: React.FC = () => {
  const { paperId = '' } = useParams<{ paperId: string }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const bn = language === 'bn';

  const [paper, setPaper] = useState<OfflinePaperRecord | null>(null);
  const [attempt, setAttempt] = useState<OfflineAttemptRecord | null>(null);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const started = useRef(false);
  useExamProtection(
    !submitted &&
      Boolean(attempt) &&
      Boolean(paper) &&
      (paper?.payload.questions?.length ?? 0) > 0,
    `offline:${paperId}`
  );

  useEffect(() => {
    let cancelled = false;

    const boot = async () => {
      if (!user?.id || !paperId) return;
      const store = await getOfflineContentStore();
      const found = await store.getPaper(paperId);
      if (cancelled) return;
      setPaper(found);

      if (found) {
        const existing = await store.listAttempts(user.id);
        const open = existing.find(
          (item) => item.paperId === paperId && item.status === 'in_progress'
        );

        if (open) {
          setAttempt(open);
          setSubmitted(false);
        } else if (!started.current) {
          started.current = true;
          setAttempt(await startOfflineAttempt({ userId: user.id, paper: found }));
        }
      }
      if (!cancelled) setLoading(false);
    };

    void boot();
    return () => {
      cancelled = true;
    };
  }, [paperId, user?.id]);

  const finish = useCallback(async () => {
    if (!attempt) return;
    const graded = await submitOfflineAttemptLocally(attempt.attemptId);
    if (graded) setAttempt(graded);
    setSubmitted(true);
  }, [attempt]);

  useEffect(() => {
    if (!attempt?.deadlineAt || submitted) return;
    const tick = () => {
      const left = Math.max(0, Math.round((attempt.deadlineAt! - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) void finish();
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [attempt, submitted, finish]);

  const questions = paper?.payload.questions ?? [];
  const question = questions[index];

  const answerKey = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const entry of paper?.payload.answers ?? []) map.set(entry.id, entry.correct_option_ids ?? []);
    return map;
  }, [paper]);

  const grade = useMemo(
    () => (paper && submitted ? gradePaper(paper, attempt?.answers ?? {}) : null),
    [paper, submitted, attempt?.answers]
  );

  const choose = async (optionId: string) => {
    if (!attempt || submitted || !question) return;
    const next = await saveOfflineAnswer(attempt.attemptId, String(question.id), optionId);
    if (next) setAttempt(next);
  };

  const title = paper?.payload.paper
    ? (bn ? paper.payload.paper.title : paper.payload.paper.titleEn || paper.payload.paper.title) ||
      paper.paperId
    : '';

  if (loading) {
    return <p className="p-4 text-sm text-text-secondary">{t('common.loading')}</p>;
  }

  if (!paper || !question) {
    return (
      <div className="mx-auto max-w-3xl p-4">
        <p className="text-sm text-text-secondary">{t('offline.noPapers')}</p>
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="mt-3 rounded-xl border border-card-border px-3 py-2 text-sm font-semibold"
        >
          {t('admission.back')}
        </button>
      </div>
    );
  }

  const selected = attempt?.answers[String(question.id)] ?? null;
  const correct = answerKey.get(String(question.id)) ?? [];
  const options = (question.options ?? []) as Array<Record<string, any>>;
  // A downloaded image is stored as a data URL, a remote one still points at
  // its host; the same <img> renders both.
  const bodyImageUrl = (question.body as { image_url?: string | null } | undefined)?.image_url ?? null;
  // The stimulus a question belongs to, when the payload carries one.
  const comprehension = question.comprehension as
    | { body?: string | null; image_url?: string | null }
    | undefined;

  return (
    <div
      className="mx-auto min-h-screen max-w-3xl px-4 pb-28 pt-3"
      data-testid="offline-exam-page"
    >
      <header className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => { if (!requestExamExitConfirmation()) navigate(-1); }}
          aria-label={t('admission.back')}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-card-border text-text-secondary"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <h1 className="min-w-0 flex-1 truncate font-['Noto_Sans_Bengali'] text-sm font-bold text-text-primary">
          {title}
        </h1>
        {remaining !== null && !submitted ? (
          <span className="inline-flex items-center gap-1 rounded-lg bg-surface-elevated px-2 py-1 text-[12px] font-semibold text-text-secondary">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {String(Math.floor(remaining / 60)).padStart(2, '0')}:
            {String(remaining % 60).padStart(2, '0')}
          </span>
        ) : null}
      </header>

      <p className="mt-2 text-[11px] text-text-secondary">
        {index + 1} / {questions.length}
      </p>

      {comprehension?.body ? (
        <div className="mt-2 rounded-xl border border-card-border bg-surface p-3">
          {comprehension.image_url ? (
            <img
              src={String(comprehension.image_url)}
              alt=""
              className="mb-3 max-h-64 w-full rounded-lg border border-card-border bg-surface-elevated object-contain"
            />
          ) : null}
          <div className="font-['Noto_Sans_Bengali'] text-[14px] leading-relaxed text-text-secondary">
            <MathDisplay content={String(comprehension.body)} />
          </div>
        </div>
      ) : null}

      <div className="mt-2 font-['Noto_Sans_Bengali'] text-[15px] leading-[1.8] text-text-primary">
        <MathDisplay content={String(question.body?.text_bn ?? question.body?.text_en ?? '')} />
      </div>

      {bodyImageUrl ? (
        <img
          src={bodyImageUrl}
          alt=""
          className="mt-2 max-h-72 w-full rounded-lg border border-card-border bg-surface object-contain"
        />
      ) : null}

      <div className="mt-3 space-y-2">
        {options.map((option) => {
          const id = String(option.id);
          const isSelected = selected === id;
          const isCorrect = correct.includes(id);
          const reveal = submitted && isCorrect;
          const wrongPick = submitted && isSelected && !isCorrect;

          return (
            <button
              key={id}
              type="button"
              disabled={submitted}
              onClick={() => void choose(id)}
              className={`flex w-full items-start gap-2 rounded-xl border p-3 text-left text-[14px] leading-[1.7] transition-colors ${
                reveal
                  ? 'border-emerald-500 bg-emerald-500/10'
                  : wrongPick
                    ? 'border-red-500 bg-red-500/10'
                    : isSelected
                      ? 'border-primary bg-primary/10'
                      : 'border-card-border'
              }`}
            >
              {reveal ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> : null}
              {wrongPick ? <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" /> : null}
              <span className="min-w-0 flex-1 font-['Noto_Sans_Bengali'] text-text-primary">
                <MathDisplay content={String(option.text_bn ?? option.text_en ?? '')} />
                {option.image_url ? (
                  <img
                    src={String(option.image_url)}
                    alt=""
                    className="mt-2 max-h-32 rounded-md border border-card-border object-contain"
                  />
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {submitted && (question.explanation as any) ? (
        <div className="mt-3 rounded-xl border border-card-border bg-surface-elevated p-3 font-['Noto_Sans_Bengali'] text-[13px] leading-[1.8] text-text-secondary">
          <MathDisplay
            content={String((question.explanation as any).bn ?? (question.explanation as any).en ?? '')}
          />
        </div>
      ) : null}

      {submitted && grade ? (
        <div className="mt-4 rounded-2xl border border-card-border bg-card-bg p-3">
          <p className="font-['Noto_Sans_Bengali'] text-[13px] font-bold text-text-primary">
            {bn ? 'ফলাফল' : 'Result'}: {grade.score} / {grade.total}
          </p>
          <p className="mt-1 text-[11px] text-text-secondary">
            {bn ? 'সঠিক' : 'Correct'} {grade.correct} · {bn ? 'ভুল' : 'Wrong'} {grade.wrong} ·{' '}
            {bn ? 'বাদ' : 'Skipped'} {grade.skipped}
          </p>
          <p className="mt-1 text-[11px] text-text-secondary">
            {bn
              ? 'ইন্টারনেট এলে ফলাফল নিজে থেকেই সিঙ্ক হবে।'
              : 'This attempt syncs automatically once you are online.'}
          </p>
        </div>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 border-t border-card-border bg-card-bg p-3">
        <div className="mx-auto flex max-w-3xl items-center gap-2">
          <button
            type="button"
            disabled={index === 0}
            onClick={() => setIndex((value) => Math.max(0, value - 1))}
            className="flex-1 rounded-xl border border-card-border py-2.5 text-sm font-semibold text-text-secondary disabled:opacity-40"
          >
            {bn ? 'আগের' : 'Previous'}
          </button>
          {index < questions.length - 1 ? (
            <button
              type="button"
              onClick={() => setIndex((value) => Math.min(questions.length - 1, value + 1))}
              className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-white"
            >
              {bn ? 'পরের' : 'Next'}
            </button>
          ) : !submitted ? (
            <button
              type="button"
              onClick={() => void finish()}
              className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-white"
            >
              {bn ? 'জমা দাও' : 'Submit'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="flex-1 rounded-xl bg-primary py-2.5 text-sm font-semibold text-white"
            >
              {bn ? 'শেষ' : 'Done'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default OfflineExamPage;
