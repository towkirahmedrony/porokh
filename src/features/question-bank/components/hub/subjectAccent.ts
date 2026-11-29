/**
 * The accent a subject tile draws its icon square in.
 *
 * Eight hues live in the theme as `--subject-N-surface` / `--subject-N-ink`
 * pairs, one set per theme, so a hue is a semantic token rather than a colour
 * written into a component. The class names below are spelled out because the
 * Tailwind content scan reads source text: a template such as
 * `bg-subject-${n}-surface` would never be generated.
 *
 * A subject picks a hue from its own key, so it keeps the same colour on every
 * screen and after any re-sort of the grid. The hash carries no meaning; it only
 * spreads subjects over the palette.
 */

export interface SubjectAccent {
  /** The tinted square behind the icon. */
  surface: string;
  /** The icon, drawn on that square. */
  ink: string;
}

export const SUBJECT_ACCENTS: readonly SubjectAccent[] = [
  { surface: 'bg-subject-1-surface', ink: 'text-subject-1-ink' },
  { surface: 'bg-subject-2-surface', ink: 'text-subject-2-ink' },
  { surface: 'bg-subject-3-surface', ink: 'text-subject-3-ink' },
  { surface: 'bg-subject-4-surface', ink: 'text-subject-4-ink' },
  { surface: 'bg-subject-5-surface', ink: 'text-subject-5-ink' },
  { surface: 'bg-subject-6-surface', ink: 'text-subject-6-ink' },
  { surface: 'bg-subject-7-surface', ink: 'text-subject-7-ink' },
  { surface: 'bg-subject-8-surface', ink: 'text-subject-8-ink' },
];

/**
 * The accent for a subject. The key should be the subject's stable identity
 * (slug, then English name, then id) — never its position in the grid.
 */
export const subjectAccentFor = (key: string): SubjectAccent => {
  let hash = 5381;
  for (let index = 0; index < key.length; index += 1) {
    hash = ((hash << 5) + hash + key.charCodeAt(index)) >>> 0;
  }
  return SUBJECT_ACCENTS[hash % SUBJECT_ACCENTS.length];
};

/** The key a subject row is coloured by, in the order the tiles are built. */
export const subjectAccentKey = (row: {
  id: string;
  labelEn?: string | null;
}): string => (row.labelEn?.trim() || row.id).toLowerCase();
