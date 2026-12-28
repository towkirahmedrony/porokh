import { Link } from 'react-router-dom';
import { subjectIconFor } from '@/components/subject-icons';
import { subjectAccentFor, subjectAccentKey } from './subjectAccent';

/**
 * One subject on the bank home.
 *
 * The tile is a centred stack: the subject's icon in a tinted square, its name,
 * and how many questions are behind it. The colour comes from the subject's own
 * key, so a subject keeps its hue wherever it appears, and the icon comes from
 * the subject icon set rather than one repeated book glyph.
 *
 * The name reserves two lines even when it needs one, so the icon and the count
 * sit at the same height in every tile of a row.
 */
export function HubSubjectTile({
  href,
  subjectId,
  label,
  nameBn,
  nameEn,
  meta,
  delayMs = 0,
}: {
  href: string;
  /** The subject's own id; the tile's colour and icon are both derived from it. */
  subjectId: string;
  /** The name in the reader's language. */
  label: string;
  nameBn: string;
  nameEn: string | null;
  /** The count line, already localised. An empty subject prints "০টি প্রশ্ন". */
  meta: string;
  /** Staggers the entrance so a grid resolves top-left to bottom-right. */
  delayMs?: number;
}) {
  const Icon = subjectIconFor({ name_bn: nameBn, name_en: nameEn });
  const accent = subjectAccentFor(subjectAccentKey({ id: subjectId, labelEn: nameEn }));

  return (
    // The entrance animation sits on a wrapper on purpose: `pk-rise` fills its
    // final keyframe, and a filled transform outranks the press scale below.
    <div style={delayMs ? { animationDelay: `${delayMs}ms` } : undefined} className="pk-rise">
      <Link
        to={href}
        className="group relative flex h-full min-h-[132px] touch-manipulation select-none flex-col items-center justify-center overflow-hidden rounded-[20px] border border-card-border bg-card-bg p-3.5 text-center !no-underline transition-[transform,border-color] duration-150 active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none"
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 rounded-[20px] opacity-0 transition-opacity duration-150 group-active:opacity-100 motion-reduce:transition-none ${accent.surface}`}
        />

        <span
          aria-hidden="true"
          className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] ${accent.surface}`}
        >
          <Icon size={28} className={accent.ink} />
        </span>

        <span className="relative mt-3 min-h-[3.25em] w-full pb-0.5 pt-0.5 font-bengali text-[15px] font-semibold leading-relaxed text-text-primary line-clamp-2 [text-wrap:balance]">
          {label}
        </span>

        {/* Bengali numerals and the ti-kar need the Bengali face and a line box
            tall enough for their matras; a Latin stack with tabular figures and
            a 1rem line height squashed them into unreadable strokes. */}
        <span className="relative mt-1.5 block font-bengali text-[12.5px] font-semibold leading-relaxed text-text-secondary">
          {meta}
        </span>
      </Link>
    </div>
  );
}
