import type { ReactNode } from 'react';
import { useLanguage } from '@/shared/i18n/LanguageProvider';

/**
 * Shared Login/Register brand header.
 *
 * The logo glyph is inlined (not <img>) so its fill can follow the theme
 * primary token — identical to the login button's bg-primary, including
 * runtime preset overrides. The viewBox is cropped to the glyph's true
 * bounding box in the 512x512 source mark (x 131.192–381.684,
 * y 93.512–418.488, measured with getBBox) plus 10 units of padding, so
 * h-16 renders the whole mark at ~60px tall instead of ~40px, uncropped.
 */
export default function AuthBrandHeader({ children }: { children?: ReactNode }) {
  const { t } = useLanguage();

  return (
    <div className="mb-10 flex flex-col items-center">
      <svg
        viewBox="121.19 83.51 270.49 344.98"
        fill="currentColor"
        className="h-16 w-auto text-primary drop-shadow-sm mb-3"
        role="img"
        aria-label="Porokh (পরোখ)"
      >
        <path d="M131.192 93.512H262.134A119.55 119.55 0 0 1 262.134 332.612H223.327V418.488H187.024V296.309H262.134A83.247 83.247 0 0 0 262.134 129.815H167.245V220.698A78.114 78.114 0 0 0 131.192 242.981ZM131.192 418.488V295.808A57.584 57.584 0 0 1 188.777 238.224H262.134A25.412 25.412 0 0 0 262.134 187.4H223.077V218.195H187.024V150.846H262.134A62.091 62.091 0 0 1 262.134 275.028H188.777A21.281 21.281 0 0 0 167.245 296.309V418.488Z" />
      </svg>
      <h1 className="text-2xl font-bold tracking-tight text-text-primary">
        {t('brand.name')}
      </h1>
      <p className="mt-1.5 text-[15px] font-medium tracking-[0.08em] uppercase text-text-primary/70">
        {t('auth.brandTagline')}
      </p>
      {children}
    </div>
  );
}
