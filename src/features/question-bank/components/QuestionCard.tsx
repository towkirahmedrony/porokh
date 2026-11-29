import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  Eye,
  Flag,
  Lock,
  X,
} from 'lucide-react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import {
  localizeDigits,
  type AppLanguage,
  type AppMessageKey,
} from '@/shared/i18n/messages';
import MathDisplay from '@/shared/components/content/MathDisplay';
import QuestionText from '@/shared/components/content/QuestionText';
import { Button } from '@/shared/components/ui/Button';
import {
  getChapterName,
  getExamBadge,
  getExplanationText,
  getOptionText,
  getQuestionText,
  getSubjectName,
  getTopicName,
} from '../services/questionBankMapper';
import type { QuestionBankQuestion } from '../types/questionBank';

/**
 * One question in a read view.
 *
 * The frame is the attempt card's frame — same radius, same option rows, same
 * ক/খ/গ/ঘ badge — so revising a past paper and reviewing an attempt feel like
 * one screen. What differs is what the reader may do: answers start hidden, one
 * tap on an option (or on "উত্তর দেখুন") reveals only this question, and the
 * explanation stays collapsed until it is asked for.
 */

interface QuestionCardProps {
  question: QuestionBankQuestion;
  index: number;
  language: AppLanguage;
  correctOptionIds: string[] | null;
  answersRevealed: boolean;
  isAnswerKeyLoading?: boolean;
  isAnswerKeyError?: boolean;
  isBookmarkUpdating: boolean;
  onBookmarkToggle: (questionId: string, isBookmarked: boolean) => Promise<void>;
  /**
   * A subject read mixes exams, so it prints where a question came from. A
   * paper read does not: every card there has the same source as the header.
   */
  showSource?: boolean;
  /** Compact Bangla institution labels, keyed by institution id. */
  institutionShortNames?: Record<string, string>;
  /** Opens the existing question-report flow. */
  onReport?: (questionId: string) => void;
}

const OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'];

const difficultyKeys: Record<string, AppMessageKey> = {
  easy: 'questionBank.difficultyEasy',
  medium: 'questionBank.difficultyMedium',
  hard: 'questionBank.difficultyHard',
};

const QuestionCard: React.FC<QuestionCardProps> = React.memo(function QuestionCard({
  question,
  index,
  language,
  correctOptionIds,
  answersRevealed,
  isAnswerKeyLoading = false,
  isAnswerKeyError = false,
  isBookmarkUpdating,
  onBookmarkToggle,
  showSource = false,
  institutionShortNames,
  onReport,
}) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [isSavingBookmark, setIsSavingBookmark] = useState(false);
  const [chosenOptionId, setChosenOptionId] = useState<string | null>(null);
  const [revealedHere, setRevealedHere] = useState(false);
  const [explanationOpen, setExplanationOpen] = useState(false);

  // "সব উত্তর দেখান" starts every card clean; turning it off also clears the
  // per-card choice so a hidden answer cannot leak back through old state.
  useEffect(() => {
    setChosenOptionId(null);
    setRevealedHere(false);
    if (!answersRevealed) setExplanationOpen(false);
  }, [answersRevealed]);

  const questionText = getQuestionText(question, language);
  const explanation = getExplanationText(question, language);
  const subjectName = getSubjectName(question, language);
  const chapterName = getChapterName(question, language);
  const topicName = getTopicName(question, language);

  const correctIds = useMemo(
    () => new Set((correctOptionIds ?? []).map(String)),
    [correctOptionIds]
  );
  const hasAnswerKey = correctIds.size > 0;
  const revealed = answersRevealed || revealedHere;

  const sourceChip = useMemo(() => {
    if (!showSource) return null;

    const compactName = question.institutionId
      ? institutionShortNames?.[question.institutionId] ?? null
      : null;
    const institution = compactName || question.institutionNameBn;
    // The unit's own name carries its syllabus in brackets; the chip keeps the
    // part a student uses to recognise the unit.
    const unit = question.admissionUnitNameBn?.split('(')[0]?.trim() || null;
    const year = question.examYear
      ? localizeDigits(question.examYear, language)
      : null;

    if (institution || unit) {
      return [institution, unit, year].filter(Boolean).join(' · ');
    }

    // HSC rows carry a board reference rather than a university one.
    const badge = getExamBadge(question, language);
    if (!badge) return null;
    return [badge.label, badge.year ? localizeDigits(badge.year, language) : null]
      .filter(Boolean)
      .join(' · ');
  }, [showSource, question, language, institutionShortNames]);

  const breadcrumb = [subjectName, chapterName, topicName]
    .filter(Boolean)
    .join(' › ');

  const difficultyKey = question.difficultyLevel
    ? difficultyKeys[question.difficultyLevel]
    : null;

  const handleBookmarkToggle = useCallback(async () => {
    if (isSavingBookmark || isBookmarkUpdating) return;

    setIsSavingBookmark(true);
    try {
      await onBookmarkToggle(question.id, question.isBookmarked);
    } catch {
      toast.error(t('questionBank.bookmarkFailed'));
    } finally {
      setIsSavingBookmark(false);
    }
  }, [
    isSavingBookmark,
    isBookmarkUpdating,
    onBookmarkToggle,
    question.id,
    question.isBookmarked,
    t,
  ]);

  const revealAnswer = (optionId: string | null) => {
    if (revealed) return;
    setChosenOptionId(optionId);
    setRevealedHere(true);
  };

  return (
    <article className="overflow-hidden rounded-[20px] bg-card-bg [contain-intrinsic-size:auto_340px] [content-visibility:auto]">
      <header className="flex items-start justify-between gap-2 px-4 pb-1 pt-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[12px] font-bold leading-5 text-text-secondary">
              {t('questionBank.questionNumber', {
                index: localizeDigits(index + 1, language),
              })}
            </span>

            {difficultyKey ? (
              <span className="inline-flex items-center rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-text-secondary">
                {t(difficultyKey)}
              </span>
            ) : null}
          </div>

          {breadcrumb ? (
            <p className="mt-0.5 line-clamp-1 text-[10.5px] font-medium leading-snug text-text-secondary">
              {breadcrumb}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center">
          {onReport ? (
            <button
              type="button"
              onClick={() => onReport(question.id)}
              aria-label={t('questionBank.reportAria')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full text-text-secondary transition-colors active:bg-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <Flag className="h-[17px] w-[17px]" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            className={`-mr-1 inline-flex h-11 w-11 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
              question.isBookmarked
                ? 'text-primary'
                : 'text-text-secondary active:bg-surface'
            }`}
            disabled={isBookmarkUpdating || isSavingBookmark}
            aria-label={
              question.isBookmarked
                ? t('questionBank.removeBookmark')
                : t('questionBank.addBookmark')
            }
            aria-pressed={question.isBookmarked}
            onClick={() => void handleBookmarkToggle()}
          >
            {question.isBookmarked ? (
              <BookmarkCheck className="h-[18px] w-[18px] fill-current" aria-hidden="true" />
            ) : (
              <Bookmark className="h-[18px] w-[18px]" aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {question.isLocked ? (
        <div className="px-4 pb-4">
          <div className="rounded-2xl border border-dashed border-border-color bg-surface p-3.5">
            <p className="flex items-center gap-2 text-sm font-semibold text-text-primary">
              <Lock className="h-4 w-4 text-accent" aria-hidden="true" />
              {t('questionBank.lockedPreview')}
            </p>
            <p className="mt-1 text-[11px] font-medium leading-relaxed text-text-secondary">
              {t('questionBank.lockedHint')}
            </p>
            <Button
              className="mt-3 h-10 rounded-xl px-3 text-xs font-bold"
              onClick={() => navigate('/premium')}
            >
              {t('questionBank.viewPremium')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="px-4 pb-4">
          <div className="min-w-0 font-bengali text-[14px] font-medium leading-6 text-text-primary [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden">
            {questionText ? (
              <QuestionText text={questionText} />
            ) : (
              <p>{t('questionBank.noPreview')}</p>
            )}
          </div>

          {question.body.image_url ? (
            <img
              src={question.body.image_url}
              alt={t('questionBank.questionImageAlt')}
              loading="lazy"
              className="mt-3 max-h-56 w-auto max-w-full rounded-xl border border-border-color object-contain"
            />
          ) : null}

          {sourceChip ? (
            <div className="mt-2.5">
              <span className="inline-flex max-w-full items-center rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-text-secondary">
                <span className="min-w-0 truncate whitespace-nowrap">{sourceChip}</span>
              </span>
            </div>
          ) : null}

          {question.options.length > 0 && (
            <ul className="mt-3 space-y-2">
              {question.options.map((option, optionIndex) => {
                const optionId = String(option.id);
                const optionText = getOptionText(option, language);
                const isAnswer = revealed && hasAnswerKey && correctIds.has(optionId);
                const isChosen = chosenOptionId !== null && chosenOptionId === optionId;
                const isWrongChoice = revealed && isChosen && hasAnswerKey && !isAnswer;
                const isUserCorrect = isAnswer && isChosen;
                // After the key is out, options that are neither the answer nor
                // the student's pick step back instead of competing with them.
                const isMuted =
                  revealed && hasAnswerKey && !isAnswer && !isWrongChoice;

                return (
                  <li key={optionId}>
                    <button
                      type="button"
                      disabled={revealed}
                      aria-pressed={isChosen}
                      onClick={() => revealAnswer(optionId)}
                      className={`flex min-h-[48px] w-full items-start gap-2.5 rounded-xl border-[1.5px] px-3 py-2.5 text-left text-[13px] leading-6 transition-[background-color,border-color,opacity] duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-default motion-reduce:transition-none ${
                        isAnswer
                          ? 'border-success-border bg-success-surface text-text-primary'
                          : isWrongChoice
                            ? 'border-danger-border bg-danger-surface text-text-primary'
                            : isChosen
                              ? 'border-primary/60 bg-primary/5 text-text-primary'
                              : 'border-border-color bg-surface text-text-primary'
                      } ${isMuted ? 'opacity-60' : ''}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-colors duration-200 motion-reduce:transition-none ${
                          isAnswer || isWrongChoice ? 'pk-answer-pop' : ''
                        } ${
                          isAnswer
                            ? 'bg-success-solid text-success-on-solid'
                            : isWrongChoice
                              ? 'bg-danger-solid text-danger-on-solid'
                              : isChosen
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-secondary text-text-secondary'
                        }`}
                      >
                        {isAnswer ? (
                          <Check size={13} strokeWidth={3} />
                        ) : isWrongChoice ? (
                          <X size={13} strokeWidth={3} />
                        ) : (
                          OPTION_LABELS[optionIndex] ??
                          localizeDigits(optionIndex + 1, language)
                        )}
                      </span>

                      <div className="min-w-0 flex-1 font-bengali">
                        {optionText ? (
                          <MathDisplay content={optionText} />
                        ) : (
                          <span className="text-text-secondary">—</span>
                        )}
                        {option.image_url ? (
                          <img
                            src={option.image_url}
                            alt=""
                            loading="lazy"
                            className="mt-1.5 max-h-32 w-auto max-w-full rounded-lg border border-border-color"
                          />
                        ) : null}

                        {isWrongChoice ? (
                          <span className="mt-0.5 block text-[10px] font-semibold leading-4 text-danger-ink">
                            {t('questionBank.yourAnswer')}
                          </span>
                        ) : null}
                        {isAnswer ? (
                          <span className="mt-0.5 block text-[10px] font-semibold leading-4 text-success-ink">
                            {isUserCorrect
                              ? t('questionBank.correctAnswerYours')
                              : t('questionBank.correctAnswer')}
                          </span>
                        ) : null}
                      </div>

                      {isAnswer ? (
                        <Check
                          size={16}
                          className="mt-1 shrink-0 text-success"
                          aria-hidden="true"
                        />
                      ) : null}
                      {isWrongChoice ? (
                        <X
                          size={16}
                          className="mt-1 shrink-0 text-danger"
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {!revealed ? (
            <button
              type="button"
              onClick={() => revealAnswer(null)}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border-color bg-surface px-3 text-[12.5px] font-bold text-primary transition-colors active:bg-surface-elevated focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
            >
              <Eye className="h-4 w-4" aria-hidden="true" />
              {t('questionBank.showAnswer')}
            </button>
          ) : (
            <>
              {!hasAnswerKey && !isAnswerKeyLoading ? (
                <p className="mt-3 text-[11px] font-medium leading-relaxed text-text-secondary">
                  {isAnswerKeyError
                    ? t('questionBank.answerLoadFailed')
                    : t('questionBank.answerUnavailable')}
                </p>
              ) : null}

              {explanation ? (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setExplanationOpen((open) => !open)}
                    aria-expanded={explanationOpen}
                    className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-app px-3 text-left text-[12px] font-semibold text-text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
                  >
                    {t('questionBank.explanation')}
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className={`shrink-0 transition-transform motion-reduce:transition-none ${
                        explanationOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {explanationOpen ? (
                    <div className="mt-2 rounded-xl bg-surface px-3 py-2.5 font-bengali text-[13px] leading-6 text-text-primary">
                      <MathDisplay content={explanation} className="whitespace-pre-line" />
                    </div>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}
    </article>
  );
});

export default QuestionCard;
