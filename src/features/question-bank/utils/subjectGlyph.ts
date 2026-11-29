import {
  Atom,
  BookOpen,
  Calculator,
  FlaskConical,
  Globe,
  Languages,
  Laptop,
  Leaf,
  type LucideIcon,
} from 'lucide-react';

/**
 * A subject's own glyph for its tile.
 *
 * Subjects have no artwork in the product, and copying another site's icons is
 * not an option, so each subject maps to an icon from the app's existing set by
 * what it is about. Anything unrecognised keeps the open-book default, which is
 * also the bank's own mark.
 */
const RULES: Array<{ pattern: RegExp; icon: LucideIcon }> = [
  { pattern: /পদার্থ|physics/i, icon: Atom },
  { pattern: /রসায়ন|chemistry/i, icon: FlaskConical },
  { pattern: /গণিত|math/i, icon: Calculator },
  { pattern: /জীব|botany|zoology|biology/i, icon: Leaf },
  { pattern: /ইংরেজি|english/i, icon: Languages },
  { pattern: /ভূগোল|সাধারণ জ্ঞান|general knowledge|geography/i, icon: Globe },
  { pattern: /আইসিটি|তথ্য|ict|computer|তথ্য ও যোগাযোগ/i, icon: Laptop },
];

export const subjectIcon = (nameBn: string, nameEn?: string | null): LucideIcon => {
  const haystack = `${nameBn} ${nameEn ?? ''}`;
  return RULES.find((rule) => rule.pattern.test(haystack))?.icon ?? BookOpen;
};
