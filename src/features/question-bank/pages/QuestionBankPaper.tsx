import { useCallback, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  ChevronLeft,
  Clock3,
  Eye,
  FileText,
  RefreshCw,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import toast from 'react-hot-toast';

import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { localizeDigits } from '@/shared/i18n/messages';
import ConfirmModal from '@/shared/components/feedback/ConfirmModal';
import { practiceService, resolvePracticeError } from '@/features/practice/services/practiceService';
import type { PracticeStartResult } from '@/features/practice/types/practice';
import { usePastPaperCatalog } from '../hooks/usePastPaperCatalog';
import { findPastPaper } from '../services/questionBankPastPaperService';
import { fetchMyPaperAttempts } from '../services/questionBankAttemptService';
import { bankHomeHref, bankPaperReadHref } from '../utils/bankRoutes';
import { AttemptCard } from '../components/AttemptCard';
import type { PastPaperAttempt } from '../types/pastPaper';

/**
 * One past paper: what it is, and the two things a student can do with it.
 *
 * The primary action starts the paper through the exam engine — the same
 * attempt lifecycle, quota, XP and leaderboard rules as an admission exam. Once
 * a history row exists, the same button becomes a retake and goes through the
 * existing retake engine, with the original row as its source, so the original
 * question set and time limit are preserved and no leaderboard entry is created
 * twice.
 *
 * Previous attempts are listed from `get_my_paper_attempts` and open the normal
 * analysis page; this screen does not invent a second result view.
 */
export default function QuestionBankPaper() {
  const { paperId = '' } = useParams<{ paperId: string }>();
  const navigate = useNavigate();
  const { t, language } = useLanguage();

  const { catalog, isPending, isError, refetch } = usePastPaperCatalog();
  const entry = findPastPaper(catalog, paperId);
  const paper = entry?.paper ?? null;
  const unit = entry?.unit ?? null;
  const institution = entry?.institution ?? null;

  const [partialConfirm, setPartialConfirm] = useState<{ available: number; total: number } | null>(
    null
  );

  const attemptsQuery = useQuery({
    queryKey: ['question-bank', 'my-paper-attempts', paperId],
    queryFn: () => fetchMyPaperAttempts(paperId),
    enabled: Boolean(paperId) && Boolean(paper),
    staleTime: 1000 * 30,
  });

  const attempts: PastPaperAttempt[] = attemptsQuery.data ?? [];
  const hasAttempted = attempts.length > 0;
  const originalAttempt = useMemo(
    () => attempts.find((attempt) => attempt.isOriginal) ?? attempts[0] ?? null,
    [attempts]
  );

  const openAttempt = useCallback(
    (result: PracticeStartResult) => {
      if (result.started && result.attempt?.id) {
        navigate(`/exam/attempt/${result.attempt.id}`);
      }
    },
    [navigate]
  );

  const retakeMutation = useMutation({
    mutationFn: (historyId: string) => practiceService.startRetake(historyId, false),
    onSuccess: (result) => {
      if (result.started) {
        openAttempt(result);
        return;
      }
      if (result.reason === 'confirm_partial') {
        setPartialConfirm({
          available: result.available_count,
          total: result.total_count,
        });
        return;
      }
      if (result.reason === 'empty') toast.error(t('practice.retakeEmpty'));
    },
    onError: (error) => {
      toast.error(resolvePracticeError(error, t('practice.startFailed')));
    },
  });

  const confirmPartialMutation = useMutation({
    mutationFn: (historyId: string) => practiceService.startRetake(historyId, true),
    onSuccess: (result) => {
      setPartialConfirm(null);
      if (result.started) openAttempt(result);
      else if (result.reason === 'empty') toast.error(t('practice.retakeEmpty'));
    },
    onError: (error) => {
      setPartialConfirm(null);
      toast.error(resolvePracticeError(error, t('practice.startFailed')));
    },
  });

  const retakeBusy = retakeMutation.isPending || confirmPartialMutation.isPending;

  const handleBack = () => {
    if (window.history.state?.idx > 0) {
      navigate(-1);
      return;
    }
    navigate(unit ? `/question-bank/unit/${unit.id}` : bankHomeHref);
  };

  const startPrimary = () => {
    if (!paper) return;

    if (!hasAttempted) {
      // The regular engine starts the paper, resumes an unfinished attempt and
      // owns the quota/premium responses; the bank only chooses the destination.
      navigate(`/admission/exam/${encodeURIComponent(paper.id)}`);
      return;
    }

    const source = originalAttempt?.historyId;
    if (!source) return;
    retakeMutation.mutate(source);
  };

  const numbers = (value: number | null) =>
    value === null ? '—' : localizeDigits(String(value), language);

  if (isError) {
    return (
      <div className="min-h-full bg-app px-4 pb-24 pt-6">
        <div role="alert" className="mx-auto max-w-3xl rounded-2xl border border-border-color bg-card-bg px-4 py-6 text-center">
          <p className="text-[13px] font-semibold text-text-primary">
            {t('questionBank.hub.loadError')}
          </p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="mt-3 inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            {t('questionBank.tryAgain')}
          </button>
        </div>
      </div>
    );
  }

  if (!isPending && !paper) {
    return (
      <div className="flex min-h-full flex-col items-center justify-center bg-app px-6 pb-24 text-center">
        <p className="text-[15px] font-bold text-text-primary">
          {t('questionBank.hub.emptyTitle')}
        </p>
        <p className="mt-1 text-[12.5px] leading-6 text-text-secondary">
          {t('questionBank.hub.emptyBody')}
        </p>
        <button
          type="button"
          onClick={() => navigate(bankHomeHref)}
          className="mt-5 min-h-11 rounded-xl bg-primary px-6 text-[13px] font-bold text-primary-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          {t('questionBank.hub.title')}
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-app pb-24">
      <div className="mx-auto w-full max-w-3xl px-3 pt-1">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleBack}
            aria-label={t('questionBank.hub.back')}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>

        </div>

        <div className="min-w-0 pt-1">
          <h1 className="line-clamp-2 pb-0.5 pt-0.5 font-bengali text-[17px] font-extrabold leading-relaxed text-text-primary">
              {paper ? (language === 'en' ? paper.titleEn || paper.title : paper.title) : ''}
            </h1>
            {institution ? (
              <p className="mt-0.5 truncate py-0.5 font-bengali text-[11px] font-semibold leading-relaxed text-text-secondary">
                {[institution.nameBn, unit?.nameBn].filter(Boolean).join(' · ')}
              </p>
            ) : null}
        </div>

        {isPending || !paper ? (
          <div className="mt-3 space-y-3" role="status">
            <div className="h-20 animate-pulse rounded-[20px] bg-surface" />
            <div className="h-12 animate-pulse rounded-2xl bg-surface" />
            <div className="h-12 animate-pulse rounded-2xl bg-surface" />
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            <div className="grid grid-cols-3 gap-2 rounded-[20px] border border-card-border bg-card-bg px-3 py-3.5">
              <InfoCell
                icon={<Clock3 className="h-4 w-4 text-info" aria-hidden="true" />}
                label={t('questionBank.paper.durationLabel')}
                value={t('questionBank.paper.durationValue', {
                  value: numbers(paper.durationMin),
                })}
              />
              <InfoCell
                icon={<FileText className="h-4 w-4 text-success" aria-hidden="true" />}
                label={t('questionBank.paper.questionsLabel')}
                value={numbers(paper.questionCount)}
              />
              <InfoCell
                icon={<Trophy className="h-4 w-4 text-warning" aria-hidden="true" />}
                label={t('questionBank.paper.marksLabel')}
                value={numbers(paper.totalMarks)}
              />
            </div>

            {paper.negativeMarks !== null && paper.negativeMarks > 0 ? (
              <p className="rounded-xl bg-warning-tint px-3.5 py-2.5 text-[11.5px] font-semibold leading-relaxed text-warning-ink">
                {t('questionBank.paper.negativeNote', {
                  value: localizeDigits(String(paper.negativeMarks), language),
                })}
              </p>
            ) : null}

            <button
              type="button"
              onClick={startPrimary}
              disabled={retakeBusy || (hasAttempted && !originalAttempt)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 text-[13.5px] font-extrabold text-primary-foreground transition-colors active:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              {hasAttempted ? (
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              ) : null}
              {hasAttempted
                ? t('questionBank.paper.retake')
                : t('questionBank.paper.start')}
            </button>

            <button
              type="button"
              onClick={() => navigate(bankPaperReadHref(paper.id))}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-primary/50 bg-transparent px-4 text-[13.5px] font-extrabold text-primary transition-colors active:bg-primary/[0.06] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              {t('questionBank.paper.viewQuestions')}
            </button>

            {attemptsQuery.isError ? (
              <div className="rounded-2xl border border-border-color bg-card-bg px-4 py-4 text-center">
                <p className="text-[12px] font-semibold text-text-primary">
                  {t('questionBank.paper.attemptsError')}
                </p>
                <button
                  type="button"
                  onClick={() => void attemptsQuery.refetch()}
                  className="mt-2 min-h-11 rounded-xl border border-border-color bg-surface px-4 text-[12px] font-bold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                >
                  {t('questionBank.tryAgain')}
                </button>
              </div>
            ) : attempts.length > 0 ? (
              <section className="space-y-2 pt-1">
                <h2 className="px-1 font-bengali text-[13.5px] font-extrabold text-text-primary">
                  {t('questionBank.paper.attempts')}
                </h2>
                {attempts.map((attempt) => (
                  <AttemptCard key={attempt.historyId} attempt={attempt} />
                ))}
              </section>
            ) : null}
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={partialConfirm !== null}
        title={t('practice.retakePartialTitle')}
        message={t('practice.retakePartialMessage', {
          available: localizeDigits(String(partialConfirm?.available ?? 0), language),
          total: localizeDigits(String(partialConfirm?.total ?? 0), language),
        })}
        confirmText={t('practice.startAvailable')}
        cancelText={t('common.cancel')}
        onConfirm={() => {
          const source = originalAttempt?.historyId;
          if (source) confirmPartialMutation.mutate(source);
        }}
        onCancel={() => setPartialConfirm(null)}
        isLoading={confirmPartialMutation.isPending}
      />
    </div>
  );
}

function InfoCell({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      {icon}
      <span className="text-[13px] font-extrabold tabular-nums text-text-primary">
        {value}
      </span>
      <span className="text-[10px] font-semibold text-text-secondary">{label}</span>
    </div>
  );
}
