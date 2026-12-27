import React from 'react';
import { InlineMath, BlockMath } from 'react-katex';
import 'katex/dist/katex.min.css';

export interface KatexMathProps {
  math: string;
  block?: boolean;
}

/**
 * KaTeX behind a dynamic import.
 *
 * KaTeX plus its CSS and fonts is the single largest dependency in the bundle,
 * and the History tab imports a question card that imports MathDisplay — which
 * put all of it in the startup chunk. The engine now loads the first time a
 * formula is actually rendered; until then the raw formula text is shown.
 */
const KatexMath: React.FC<KatexMathProps> = ({ math, block = false }) =>
  block ? <BlockMath math={math} /> : <InlineMath math={math} />;

export default KatexMath;
