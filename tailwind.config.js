/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        'app': 'var(--bg-app)',
        'surface': 'var(--bg-surface)',
        'surface-elevated': 'var(--bg-surface-elevated)',
        'text-primary': 'var(--text-primary)',
        'text-secondary': 'var(--text-secondary)',
        'border-color': 'var(--border-color)',
        'input-bg': 'var(--input-bg)',
        'input-border': 'var(--input-border)',
        'primary': 'var(--primary)',
        'primary-foreground': 'var(--primary-foreground)',
        'secondary': 'var(--secondary)',
        'accent': 'var(--accent)',
        'success': 'var(--success)',
        'success-surface': 'var(--success-surface)',
        'success-border': 'var(--success-border)',
        'success-ink': 'var(--success-ink)',
        'success-solid': 'var(--success-solid)',
        'success-on-solid': 'var(--success-on-solid)',
        'warning': 'var(--warning)',
        'warning-tint': 'var(--warning-tint)',
        'warning-ink': 'var(--warning-ink)',
        'danger': 'var(--danger)',
        'danger-surface': 'var(--danger-surface)',
        'danger-border': 'var(--danger-border)',
        'danger-ink': 'var(--danger-ink)',
        'danger-solid': 'var(--danger-solid)',
        'danger-on-solid': 'var(--danger-on-solid)',
        'info': 'var(--info)',
        'nav-bg': 'var(--nav-bg)',
        'nav-text': 'var(--nav-text)',
        'card-bg': 'var(--card-bg)',
        'card-border': 'var(--card-border)',
        'badge-bg': 'var(--badge-bg)',
        'badge-text': 'var(--badge-text)',
        'focus-ring': 'var(--focus-ring)',
        'grp-bg': 'var(--grp-bg)',
        'grp-primary': 'var(--grp-primary)',
        'grp-primary-dark': 'var(--grp-primary-dark)',
        'grp-primary-tint': 'var(--grp-primary-tint)',
        'grp-surface-tint': 'var(--grp-surface-tint)',
        'grp-hairline': 'var(--grp-hairline)',
        'grp-text': 'var(--grp-text)',
        'grp-muted': 'var(--grp-muted)',
        'grp-gold-tint': 'var(--grp-gold-tint)',
        'grp-gold-ink': 'var(--grp-gold-ink)',
        // Subject tile accents. Generated so a hue only has to exist once, in
        // the theme variables; the class names themselves are written literally
        // in subjectAccent.ts so the content scan can see them.
        ...Object.fromEntries(
          Array.from({ length: 8 }, (_, index) => {
            const hue = index + 1;
            return [
              [`subject-${hue}-surface`, `var(--subject-${hue}-surface)`],
              [`subject-${hue}-ink`, `var(--subject-${hue}-ink)`],
            ];
          }).flat()
        ),
      },
      fontFamily: {
        sans: ['Inter', 'Hind Siliguri', 'sans-serif'],
        bengali: ['Noto Sans Bengali', 'Hind Siliguri', 'sans-serif'],
        hind: ['Hind Siliguri', 'Noto Sans Bengali', 'sans-serif'],
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
}
