import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Eye,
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

interface QuestionCardProps {
  question: QuestionBankQuestion;
  index: number;
  language: AppLanguage;
  correctOptionIds: string[] | null;
  answersRevealed: boolean;
  isAnswerKeyLoading?: boolean;
  isBookmarkUpdating: boolean;
  onBookmarkToggle: (questionId: string, isBookmarked: boolean) => Promise<void>;
}

const OPTION_LABELS = ['ক', 'খ', 'গ', 'ঘ', 'ঙ', 'চ'];

const difficultyKeys: Record<string, AppMessageKey> = {
  easy: 'questionBank.difficultyEasy',
  medium: 'questionBank.difficultyMedium',
  hard: 'questionBank.difficultyHard',
};

const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  index,
  language,
  correctOptionIds,
  answersRevealed,
  isAnswerKeyLoading = false,
  isBookmarkUpdating,
  onBookmarkToggle,
}) => {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [isSavingBookmark, setIsSavingBookmark] = useState(false);
  const [chosenOptionId, setChosenOptionId] = useState<string | null>(null);
  const [revealedHere, setRevealedHere] = useState(false);

  // "সব উত্তর দেখান" starts every card clean; turning it off also clears the
  // per-card choice so a hidden answer cannot leak back through old state.
  useEffect(() => {
    setChosenOptionId(null);
    setRevealedHere(false);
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

  const metaChips = useMemo(() => {
    const chips: string[] = [];
    if (question.institutionShortName) chips.push(question.institutionShortName);
    if (question.admissionUnitCode) chips.push(question.admissionUnitCode);
    if (question.examYear) {
      chips.push(localizeDigits(question.examYear, language));
    }

    if (chips.length > 0) return chips;

    const badge = getExamBadge(question, language);
    if (!badge) return chips;
    if (badge.label) chips.push(badge.label);
    if (badge.year) chips.push(localizeDigits(badge.year, language));
    return chips;
  }, [question, language]);

  const breadcrumb = metaChips.length === 0
    ? [subjectName, chapterName, topicName].filter(Boolean).join(' › ')
    : [subjectName, chapterName].filter(Boolean).join(' › ');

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
    <article className="overflow-hidden rounded-[22px] border border-card-border bg-card-bg text-text-primary shadow-sm">
      <header className="flex items-start justify-between gap-2 px-4 pb-1 pt-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[11.5px] font-bold leading-5 text-text-secondary">
              {t('questionBank.questionNumber', {
                index: localizeDigits(index + 1, language),
              })}
            </span>

            {difficultyKey && (
              <span className="inline-flex items-center rounded-md bg-surface px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-text-secondary">
                {t(difficultyKey)}
              </span>
            )}
          </div>

          {metaChips.length > 0 && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {metaChips.map((chip) => (
                <span
                  key={chip}
                  className="inline-flex max-w-full items-center rounded-md border border-border-color bg-surface px-1.5 py-0.5 text-[10px] font-semibold leading-4 text-text-secondary"
                >
                  <span className="truncate">{chip}</span>
                </span>
              ))}
            </div>
          )}

          {breadcrumb && (
            <p className="mt-1 line-clamp-1 text-[10.5px] font-medium leading-snug text-text-secondary">
              {breadcrumb}
            </p>
          )}
        </div>

        <button
          type="button"
          className={`-mr-1 -mt-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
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
            <BookmarkCheck className="h-5 w-5 fill-current" aria-hidden="true" />
          ) : (
            <Bookmark className="h-5 w-5" aria-hidden="true" />
          )}
        </button>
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
          <div className="mt-1.5 min-w-0 font-bengali text-[15px] font-semibold leading-7 text-text-primary [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden">
            {questionText ? (
              <QuestionText text={questionText} />
            ) : (
              <p>{t('questionBank.noPreview')}</p>
            )}
          </div>

          {question.body.image_url && (
            <img
              src={question.body.image_url}
              alt={t('questionBank.questionImageAlt')}
              loading="lazy"
              className="mt-2.5 max-h-56 w-auto max-w-full rounded-xl border border-border-color"
            />
          )}

          {question.options.length > 0 && (
            <ul className="mt-3.5 space-y-2">
              {question.options.map((option, optionIndex) => {
                const optionId = String(option.id);
                const optionText = getOptionText(option, language);
                const isAnswer = revealed && hasAnswerKey && correctIds.has(optionId);
                const isChosen = chosenOptionId !== null && chosenOptionId === optionId;
                const isWrongChoice = revealed && isChosen && hasAnswerKey && !isAnswer;

                return (
                  <li key={optionId}>
                    <button
                      type="button"
                      disabled={revealed}
                      aria-pressed={isChosen}
                      onClick={() => revealAnswer(optionId)}
                      className={`flex min-h-[52px] w-full items-start gap-2.5 rounded-2xl border px-3 py-3 text-left transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring disabled:cursor-default motion-reduce:transition-none ${
                        isAnswer
                          ? 'border-success/60 bg-success/10'
                          : isWrongChoice
                            ? 'border-danger/60 bg-danger/10'
                            : isChosen
                              ? 'border-primary/60 bg-primary/5'
                              : 'border-border-color bg-surface active:scale-[0.995]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[12px] font-bold ${
                          isAnswer
                            ? 'bg-emerald-700 text-white dark:bg-emerald-400 dark:text-emerald-950'
                            : isWrongChoice
                              ? 'bg-red-700 text-white dark:bg-red-400 dark:text-red-950'
                              : isChosen
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-secondary text-text-secondary'
                        }`}
                      >
                        {OPTION_LABELS[optionIndex] ??
                          localizeDigits(optionIndex + 1, language)}
                      </span>

                      <div className="min-w-0 flex-1 font-bengali text-[14px] leading-6 text-text-primary">
                        {optionText ? (
                          <MathDisplay content={optionText} />
                        ) : (
                          <span className="text-text-secondary">—</span>
                        )}
                        {option.image_url && (
                          <img
                            src={option.image_url}
                            alt=""
                            loading="lazy"
                            className="mt-1.5 max-h-32 w-auto max-w-full rounded-lg border border-border-color"
                          />
                        )}

                        {isChosen && !isAnswer && (
                          <span className="mt-1 block text-[10px] font-semibold leading-4 text-red-700 dark:text-red-300">
                            {t('questionBank.yourAnswer')}
                          </span>
                        )}
                        {isAnswer && (
                          <span className="mt-1 block text-[10px] font-semibold leading-4 text-emerald-700 dark:text-emerald-300">
                            {t('questionBank.correctAnswer')}
                          </span>
                        )}
                      </div>

                      {isAnswer && (
                        <Check
                          size={18}
                          className="mt-1 shrink-0 text-emerald-600 dark:text-emerald-400"
                          aria-hidden="true"
                        />
                      )}
                      {isWrongChoice && (
                        <X
                          size={18}
                          className="mt-1 shrink-0 text-red-600 dark:text-red-400"
                          aria-hidden="true"
                        />
                      )}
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
              {!hasAnswerKey && !isAnswerKeyLoading && (
                <p className="mt-3 text-[11px] font-medium leading-relaxed text-text-secondary">
                  {t('questionBank.answerUnavailable')}
                </p>
              )}

              {explanation && (
                <div className="mt-3 rounded-2xl border border-accent/20 border-l-[3px] border-l-accent bg-accent/10 px-3.5 py-3 dark:border-accent/30 dark:border-l-accent dark:bg-accent/15">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-accent">
                    {t('questionBank.explanation')}
                  </p>
                  <div className="mt-1 font-bengali text-[13.5px] leading-6 text-text-primary">
                    <MathDisplay
                      content={explanation}
                      className="whitespace-pre-line"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </article>
  );
};

export default QuestionCard;
