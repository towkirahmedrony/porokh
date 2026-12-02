import React from 'react';
import { localizeDigits } from '@/shared/i18n/messages';
import { useLanguage } from '@/shared/i18n/LanguageProvider';

interface ExamSectionHeadingProps {
  title: string;
  count: number;
  id?: string;
}

/**
 * Centred heading for one section of an exam. The count sits under the title in
 * a smaller, muted size so it labels the section without competing with the
 * question text below it.
 */
const ExamSectionHeading: React.FC<ExamSectionHeadingProps> = ({
  title,
  count,
  id,
}) => {
  const { language, t } = useLanguage();

  return (
    <div className="mb-3 border-b border-border-color pb-2.5 text-center">
      <h2
        id={id}
        className="font-bengali text-[15px] font-bold leading-6 text-text-primary"
      >
        {title}
      </h2>
      <p className="mt-0.5 font-bengali text-[10px] font-medium leading-4 text-text-secondary">
        {t('exam.sectionQuestionCount', {
          count: localizeDigits(count, language),
        })}
      </p>
    </div>
  );
};

export default ExamSectionHeading;
