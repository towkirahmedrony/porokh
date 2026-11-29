import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { HUB_TONES, hubToneFromKey, type HubTone } from './hubTones';

/**
 * One subject tile of the question bank.
 *
 * Subjects have no logo, so the tile carries a glyph instead: the subject's own
 * first letter, drawn large and faint inside the card, with a small icon badge
 * above the name. Both come from the app's icon set and the Bengali letter the
 * student already reads, so nothing here is borrowed artwork.
 */
export function HubGlyphTile({
  href,
  label,
  meta,
  glyph,
  icon,
  tone,
  delayMs = 0,
}: {
  href: string;
  label: string;
  /** The short line under the name, such as its question count. */
  meta?: string | null;
  /** The watermark letter; defaults to the first letter of the label. */
  glyph?: string;
  icon?: ReactNode;
  tone?: HubTone;
  /** Staggers the entrance so a grid resolves top-left to bottom-right. */
  delayMs?: number;
}) {
  const watermark = glyph ?? Array.from(label.trim())[0] ?? '';
  const style = HUB_TONES[tone ?? hubToneFromKey(label)];

  return (
    <Link
      to={href}
      style={delayMs ? { animationDelay: `${delayMs}ms` } : undefined}
      className={`pk-rise !no-underline [text-decoration-line:none!important] relative flex min-h-[136px] touch-manipulation select-none flex-col justify-between overflow-hidden rounded-[24px] border p-3.5 transition-[transform,border-color] duration-150 active:scale-[0.97] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring motion-reduce:transition-none ${style.card}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -right-10 -top-12 h-28 w-28 rounded-full ${style.shape}`}
      />
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-9 -left-8 h-24 w-24 rounded-full ${style.shape}`}
      />

      <span
        aria-hidden="true"
        className="pointer-events-none absolute bottom-1 right-3 select-none font-['Noto_Sans_Bengali'] text-[58px] font-extrabold leading-none text-text-primary/[0.07]"
      >
        {watermark}
      </span>

      <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white text-[15px] text-slate-700 shadow-[0_2px_10px_rgba(15,23,42,0.10)] ring-1 ring-black/[0.04]">
        {icon ?? (
          <span className="font-['Noto_Sans_Bengali'] font-extrabold" aria-hidden="true">
            {watermark}
          </span>
        )}
      </span>

      <span className="relative mt-3 min-w-0">
        <span className="line-clamp-2 font-['Noto_Sans_Bengali'] text-[13.5px] font-extrabold leading-snug text-text-primary">
          {label}
        </span>
        {meta ? (
          <span className="mt-1 block max-w-full truncate text-[10.5px] font-semibold tabular-nums text-text-secondary">
            {meta}
          </span>
        ) : null}
      </span>
    </Link>
  );
}
