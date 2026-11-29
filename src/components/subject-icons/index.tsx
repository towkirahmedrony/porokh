import type { ReactNode, SVGProps } from 'react';

type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { size?: number };

function Base({ size = 24, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

const accent = { fill: 'currentColor', fillOpacity: 0.18 } as const;

export const GeneralKnowledgeIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="11" cy="13" r="8" />
    <path d="M11 5c2.2 2.2 3.4 4.9 3.4 8S13.2 18.8 11 21c-2.2-2.2-3.4-4.9-3.4-8S8.8 7.2 11 5z" />
    <path d="M3 13h16" />
    <path {...accent} d="M19.2 2.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z" />
  </Base>
);

export const EnglishIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M4 4.5h10a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 14 13.5H9.5L6 16.5v-3H4A1.5 1.5 0 0 1 2.5 12V6A1.5 1.5 0 0 1 4 4.5z" />
    <path d="M6.4 11l2.6-4.8 2.6 4.8M7.4 9.4h3.2" />
    <path {...accent} d="M12.5 15.5h6.5a1.5 1.5 0 0 1 1.5 1.5v3a1.5 1.5 0 0 1-1.5 1.5H18l-2 1.8v-1.8h-3.5A1.5 1.5 0 0 1 11 20v-3a1.5 1.5 0 0 1 1.5-1.5z" />
  </Base>
);

export const BanglaLiteratureIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M3 11.5c3-.9 6-.5 9 1.2v7.6c-3-1.7-6-2.1-9-1.2z" />
    <path d="M12 12.7c3-1.7 6-2.1 9-1.2v7.6c-3-.9-6-.5-9 1.2z" />
    <path {...accent} d="M19.5 3.5c-4.2.4-7 2.6-8 6.2l-.5 2.3 2.4-.7c3.4-1 5.5-3.7 6.1-7.8z" />
    <path d="M11 12l3.2-4" />
  </Base>
);

export const BanglaGrammarIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21H11" />
    <path d="M14 3l4 4v2M14 3v4h4" />
    <path d="M8.5 11h5M8.5 14.5h3" />
    <path {...accent} d="M12.5 21.5l1-3.25 6.35-6.36 2.26 2.26-6.36 6.35z" />
    <path d="M13.5 18.25l2.25 2.26" />
  </Base>
);

export const AccountingIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" />
    <path {...accent} d="M8.8 6h6.4a.8.8 0 0 1 .8.8v1.9a.8.8 0 0 1-.8.8H8.8a.8.8 0 0 1-.8-.8V6.8a.8.8 0 0 1 .8-.8z" />
    <path strokeWidth={2.4} d="M8.5 13h.01M12 13h.01M15.5 13h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01" />
  </Base>
);

export const ManagementIcon = (p: IconProps) => (
  <Base {...p}>
    <path {...accent} d="M9 3.5h6a1 1 0 0 1 1 1V8a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z" />
    <path d="M12 9v3.5M5.5 12.5h13M5.5 12.5V15M12 12.5V15M18.5 12.5V15" />
    <path d="M4 15h3a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V16a1 1 0 0 1 1-1zM10.5 15h3a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V16a1 1 0 0 1 1-1zM17 15h3a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1V16a1 1 0 0 1 1-1z" />
  </Base>
);

export const FinanceIcon = (p: IconProps) => (
  <Base {...p}>
    <path {...accent} d="M12 3L3 8.5h18z" />
    <path d="M5.5 11v6M10 11v6M14 11v6M18.5 11v6M3.5 20h17" />
  </Base>
);

export const IctIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M6 4.5h12a1 1 0 0 1 1 1V15H5V5.5a1 1 0 0 1 1-1z" />
    <path d="M2.5 18h19v.5A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5z" />
    <path d="M10 8l-2.2 2.2L10 12.4M14 8l2.2 2.2L14 12.4" />
  </Base>
);

export const MarketingIcon = (p: IconProps) => (
  <Base {...p}>
    <path {...accent} d="M4 10v4a1 1 0 0 0 1 1h2l8 4V5L7 9H5a1 1 0 0 0-1 1z" />
    <path d="M18 9.5a3.5 3.5 0 0 1 0 5M7 15l1.2 4.5h2.4L9.8 17" />
  </Base>
);

export const BiologyIcon = (p: IconProps) => (
  <Base {...p}>
    <path {...accent} d="M20 4c-8 0-14 3.5-14 10 0 1.7.5 3 1.4 4.1C8.6 19.6 10.2 20 12 20c6 0 8-6.5 8-16z" />
    <path d="M6 20c2-5 5-8.5 9.5-11" />
  </Base>
);

export const PhysicsIcon = (p: IconProps) => (
  <Base {...p}>
    <circle cx="12" cy="12" r="1.6" fill="currentColor" />
    <ellipse cx="12" cy="12" rx="9.5" ry="3.8" />
    <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)" />
    <ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)" />
  </Base>
);

export const ChemistryIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M9.5 3h5M10.5 3v6L5 18.5A1.8 1.8 0 0 0 6.6 21h10.8a1.8 1.8 0 0 0 1.6-2.5L13.5 9V3" />
    <path {...accent} d="M7.8 15.5h8.4l2.3 3.6a.9.9 0 0 1-.8 1.4H6.3a.9.9 0 0 1-.8-1.4z" />
  </Base>
);

export const MathIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M18 5H7l6 7-6 7h11" />
  </Base>
);

export const GenericBookIcon = (p: IconProps) => (
  <Base {...p}>
    <path d="M4 5.5c3-1 5.5-.8 8 .8 2.5-1.6 5-1.8 8-.8v12c-3-1-5.5-.8-8 .8-2.5-1.6-5-1.8-8-.8z" />
    <path d="M12 6.3v12" />
  </Base>
);

type SubjectLike = { name_bn?: string | null; name_en?: string | null; slug?: string | null };

const rules: Array<[RegExp, (p: IconProps) => JSX.Element]> = [
  [/general knowledge|সাধারণ জ্ঞান/, GeneralKnowledgeIcon],
  [/english|ইংরেজি/, EnglishIcon],
  [/bangla\s*(2|২|2nd)|বাংলা\s*(দ্বিতীয়|২য়)/, BanglaGrammarIcon],
  [/bangla|বাংলা/, BanglaLiteratureIcon],
  [/accounting|হিসাব/, AccountingIcon],
  [/production|marketing|উৎপাদন|বিপণন/, MarketingIcon],
  [/management|ব্যবস্থাপনা/, ManagementIcon],
  [/finance|bank|insurance|ফিন্যান্স|ব্যাংক|বীমা/, FinanceIcon],
  [/\bict\b|আইসিটি|তথ্য/, IctIcon],
  [/bio|জীব/, BiologyIcon],
  [/physics|পদার্থ/, PhysicsIcon],
  [/chem|রসায়ন/, ChemistryIcon],
  [/math|গণিত/, MathIcon],
];

export function subjectIconFor(subject: SubjectLike): (p: IconProps) => JSX.Element {
  const key = `${subject.slug ?? ''} ${subject.name_en ?? ''} ${subject.name_bn ?? ''}`.toLowerCase();
  for (const [re, Icon] of rules) if (re.test(key)) return Icon;
  return GenericBookIcon;
}
