/**
 * Converts commonly occurring plain-text math in Bengali/English prose into
 * $-delimited LaTeX segments (e.g. "(25)/(2)" -> "$\\frac{25}{2}$",
 * "x + (1)/(x) এর গুরুমান" -> "$x + \\frac{1}{x}$ এর গুরুমান").
 *
 * Heuristics are conservative, not exhaustive: a run of math tokens only
 * becomes math with a strong signal (integral, sqrt, power/subscript,
 * numeric or parenthesised slash fraction, unicode math symbol, |..| pair,
 * equation, function name, or an operator between operands). Known
 * false-positive classes are explicitly rejected: hyphen dates/ranges
 * (2024-01-15, 9-10), bare single-letter slash pairs (Y/N, M/F), URL/path
 * tails after a word, slash dates (12/05/2024), and segments containing a
 * stray unmatched '$'. Conversion bails out (original text) for segments
 * over 8000 chars, nesting deeper than 24, or on any internal error.
 * HTML tags (quote-aware split) and existing $...$/$$...$$ segments are
 * never converted.
 */

type TokenKind = 'number' | 'var' | 'func' | 'symbol' | 'op' | 'word' | 'other';

interface Token {
  kind: TokenKind;
  value: string;
  start: number;
  end: number;
  spaceBefore: boolean;
}

const FUNCTIONS = new Set([
  'sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'sinh', 'cosh', 'tanh',
  'arcsin', 'arccos', 'arctan', 'log', 'ln', 'exp', 'sqrt', 'lim',
]);

const SYMBOL_LATEX: Record<string, string> = {
  'π': '\\pi', 'θ': '\\theta', 'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma',
  'δ': '\\delta', 'ε': '\\varepsilon', 'ζ': '\\zeta', 'η': '\\eta',
  'κ': '\\kappa', 'λ': '\\lambda', 'μ': '\\mu', 'ν': '\\nu', 'ξ': '\\xi',
  'ρ': '\\rho', 'σ': '\\sigma', 'τ': '\\tau', 'υ': '\\upsilon', 'φ': '\\phi',
  'χ': '\\chi', 'ψ': '\\psi', 'ω': '\\omega',
  'Γ': '\\Gamma', 'Δ': '\\Delta', 'Θ': '\\Theta', 'Λ': '\\Lambda',
  'Ξ': '\\Xi', 'Π': '\\Pi', 'Σ': '\\Sigma', 'Φ': '\\Phi', 'Ψ': '\\Psi', 'Ω': '\\Omega',
  '∞': '\\infty', '∫': '\\int', '√': '\\sqrt', '∂': '\\partial', '∇': '\\nabla',
  '∀': '\\forall', '∃': '\\exists', '∈': '\\in', '∉': '\\notin',
  '×': '\\times', '÷': '\\div', '±': '\\pm', '≤': '\\le', '≥': '\\ge',
  '≠': '\\ne', '≈': '\\approx', '°': '^{\\circ}',
};

const SYMBOL_CHARS = new Set(Object.keys(SYMBOL_LATEX));
const OP_CHARS = new Set(['+', '-', '*', '/', '=', '<', '>', '^', '_', '(', ')', '[', ']', '{', '}', '|', ',', '.', '%', '!']);
const LETTER_RE = /[\p{L}\p{M}]/u;
const MAX_DEPTH = 24;
const MAX_SEGMENT_LENGTH = 8000;

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isAsciiLetter(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let spaceBefore = false;
  while (i < text.length) {
    const ch = text[i] as string;
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      spaceBefore = true;
      i += 1;
      continue;
    }
    const start = i;
    if (isDigit(ch)) {
      let j = i;
      while (j < text.length && isDigit(text[j] as string)) j += 1;
      if (text[j] === '.' && isDigit(text[j + 1] ?? '')) {
        j += 1;
        while (j < text.length && isDigit(text[j] as string)) j += 1;
      }
      tokens.push({ kind: 'number', value: text.slice(i, j), start, end: j, spaceBefore });
      i = j;
    } else if (isAsciiLetter(ch)) {
      let j = i;
      while (j < text.length && isAsciiLetter(text[j] as string)) j += 1;
      const word = text.slice(i, j);
      const lower = word.toLowerCase();
      let kind: TokenKind = 'word';
      if (FUNCTIONS.has(lower)) kind = 'func';
      else if (lower === 'dx' || lower === 'dy' || lower === 'dz' || lower === 'dt') kind = 'var';
      else if (word.length === 1) kind = 'var';
      else if (word.length <= 3 && word === word.toUpperCase()) kind = 'var';
      tokens.push({ kind, value: word, start, end: j, spaceBefore });
      i = j;
    } else if (SYMBOL_CHARS.has(ch)) {
      tokens.push({ kind: 'symbol', value: ch, start, end: i + 1, spaceBefore });
      i += 1;
    } else if (ch === '−') {
      tokens.push({ kind: 'op', value: '-', start, end: i + 1, spaceBefore });
      i += 1;
    } else if (OP_CHARS.has(ch)) {
      tokens.push({ kind: 'op', value: ch, start, end: i + 1, spaceBefore });
      i += 1;
    } else if (LETTER_RE.test(ch)) {
      // Bengali and other scripts: consume the letter sequence as one word.
      let j = i;
      while (j < text.length && LETTER_RE.test(text[j] as string)) j += 1;
      tokens.push({ kind: 'word', value: text.slice(i, j), start, end: j, spaceBefore });
      i = j;
    } else {
      tokens.push({ kind: 'other', value: ch, start, end: i + 1, spaceBefore });
      i += 1;
    }
    spaceBefore = false;
  }
  return tokens;
}

interface Operand {
  latex: string;
  stripped: string;
  next: number;
}

function findMatching(toks: Token[], openIdx: number, open: string, close: string): number {
  let depth = 0;
  for (let i = openIdx; i < toks.length; i += 1) {
    const v = (toks[i] as Token).value;
    if (v === open) depth += 1;
    else if (v === close) {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseOperand(toks: Token[], idx: number, allowSuffix = true, depth = 0): Operand | null {
  if (depth > MAX_DEPTH) return null;
  const tok = toks[idx];
  if (!tok) return null;
  let latex = '';
  let stripped = '';
  let next = idx + 1;

  if (tok.kind === 'op' && (tok.value === '(' || tok.value === '[' || tok.value === '{')) {
    const close = tok.value === '(' ? ')' : tok.value === '[' ? ']' : '}';
    const match = findMatching(toks, idx, tok.value, close);
    if (match < 0) return null;
    const inner = convertTokens(toks.slice(idx + 1, match), depth + 1);
    if (inner === null || inner === '') return null;
    latex = tok.value + inner + close;
    stripped = inner;
    next = match + 1;
  } else if (tok.kind === 'op' && tok.value === '|') {
    let match = -1;
    for (let i = idx + 1; i < toks.length; i += 1) {
      if ((toks[i] as Token).value === '|') { match = i; break; }
    }
    if (match < 0) return null;
    const inner = convertTokens(toks.slice(idx + 1, match), depth + 1);
    if (inner === null || inner === '') return null;
    latex = '|' + inner + '|';
    stripped = latex;
    next = match + 1;
  } else if (tok.kind === 'symbol' && tok.value === '√') {
    const inner = parseOperand(toks, idx + 1, true, depth + 1);
    if (!inner) return null;
    latex = '\\sqrt{' + inner.stripped + '}';
    stripped = latex;
    next = inner.next;
  } else if (tok.kind === 'func') {
    const name = tok.value.toLowerCase();
    if (name === 'sqrt') {
      const inner = parseOperand(toks, idx + 1, true, depth + 1);
      if (!inner) return null;
      latex = '\\sqrt{' + inner.stripped + '}';
      stripped = latex;
      next = inner.next;
    } else if (toks[idx + 1]?.value === '^' || toks[idx + 1]?.value === '_') {
      const sTok = toks[idx + 1] as Token;
      const exp = parseOperand(toks, idx + 2, false, depth + 1);
      if (!exp) return null;
      latex = '\\' + name + sTok.value + '{' + exp.stripped + '}';
      stripped = latex;
      next = exp.next;
      const arg = parseOperand(toks, next, true, depth + 1);
      if (arg) {
        latex += ' ' + arg.latex;
        stripped = latex;
        next = arg.next;
      }
    } else if (toks[idx + 1]?.value === '(') {
      const inner = parseOperand(toks, idx + 1, true, depth + 1);
      if (!inner) return null;
      latex = '\\' + name + inner.latex;
      stripped = latex;
      next = inner.next;
    } else if (idx + 1 < toks.length) {
      const inner = parseOperand(toks, idx + 1, false, depth + 1);
      if (!inner) return null;
      latex = '\\' + name + ' ' + inner.latex;
      stripped = latex;
      next = inner.next;
    } else {
      latex = '\\' + name;
      stripped = latex;
    }
  } else if (tok.kind === 'number' || tok.kind === 'var') {
    latex = tok.value;
    stripped = tok.value;
  } else if (tok.kind === 'symbol' && tok.value === '∫') {
    latex = '\\int';
    stripped = latex;
    const bareTok = toks[idx + 1];
    if (bareTok && bareTok.kind === 'number') {
      const bare = parseOperand(toks, idx + 1, false, depth + 1);
      const after = bare ? toks[bare.next] : undefined;
      if (bare && after && (after.value === '^' || after.value === '_')) {
        latex += '_{' + bare.stripped + '}';
        stripped = latex;
        next = bare.next;
      }
    }
  } else if (tok.kind === 'symbol') {
    latex = SYMBOL_LATEX[tok.value] ?? tok.value;
    stripped = latex;
  } else {
    return null;
  }

  if (allowSuffix) {
    // KaTeX rejects a second subscript/superscript (a_b_c, x^2^3); stop after
    // one of each so the caller rejects the run instead of emitting bad LaTeX.
    let seenSub = false;
    let seenSuper = false;
    for (;;) {
      const s = toks[next];
      if (s && s.kind === 'op' && (s.value === '^' || s.value === '_')) {
        if (s.value === '^' && seenSuper) break;
        if (s.value === '_' && seenSub) break;
        if (s.value === '^') seenSuper = true;
        else seenSub = true;
        const exp = parseOperand(toks, next + 1, false, depth + 1);
        if (!exp) return null;
        latex += s.value + '{' + exp.stripped + '}';
        stripped = latex;
        next = exp.next;
      } else if (s && s.kind === 'op' && s.value === '!') {
        latex += '!';
        stripped = latex;
        next += 1;
      } else {
        break;
      }
    }
  }
  return { latex, stripped, next };
}

const OP_LATEX: Record<string, string> = {
  '+': '+', '-': '-', '*': '\\cdot', '=': '=', '<': '<', '>': '>',
  ',': ', ', '%': '\\%',
};

function convertTokens(toks: Token[], depth = 0): string | null {
  if (depth > MAX_DEPTH) return null;
  if (toks.length === 0) return '';
  const parts: string[] = [];
  const strippedByPart = new Map<number, string>();
  let lastOperandPart = -1;
  let expectOperand = true;
  let i = 0;
  while (i < toks.length) {
    const tok = toks[i] as Token;
    if (tok.kind === 'op' && tok.value === '/') {
      if (expectOperand || lastOperandPart < 0) return null;
      const rhs = parseOperand(toks, i + 1, true, depth);
      if (!rhs) return null;
      const frac = '\\frac{' + (strippedByPart.get(lastOperandPart) ?? '') + '}{' + rhs.stripped + '}';
      parts[lastOperandPart] = frac;
      strippedByPart.set(lastOperandPart, frac);
      i = rhs.next;
      expectOperand = false;
      continue;
    }
    if (tok.kind === 'op' && OP_LATEX[tok.value] !== undefined) {
      // Leading +/- acts as a sign on the following operand.
      if (expectOperand && (tok.value === '+' || tok.value === '-') && parts.length === 0) {
        const operand = parseOperand(toks, i + 1, true, depth);
        if (!operand) return null;
        strippedByPart.set(parts.length, operand.stripped);
        parts.push(tok.value + operand.latex);
        lastOperandPart = parts.length - 1;
        i = operand.next;
        expectOperand = false;
        continue;
      }
      if (expectOperand) return null;
      parts.push(OP_LATEX[tok.value] as string);
      lastOperandPart = -1;
      i += 1;
      expectOperand = true;
      continue;
    }
    if (tok.kind === 'op' && (tok.value === '^' || tok.value === '_')) return null;
    const operand = parseOperand(toks, i, true, depth);
    if (!operand) return null;
    strippedByPart.set(parts.length, operand.stripped);
    parts.push(operand.latex);
    lastOperandPart = parts.length - 1;
    i = operand.next;
    expectOperand = false;
  }
  if (expectOperand && parts.length > 0) return null;
  return parts.join(' ');
}

function countValue(toks: Token[], value: string): number {
  let n = 0;
  for (const t of toks) if (t.value === value) n += 1;
  return n;
}

function convertRun(raw: Token[]): { latex: string; core: Token[] } | null {
  const toks = raw.slice();
  const trimLead = new Set(['.', ',', '/', '=', '<', '>', '*', '^', '_']);
  const trimTrail = new Set(['.', ',', '/', '=', '<', '>', '*', '^', '_', '+', '-']);
  while (toks.length > 0 && (toks[0] as Token).kind === 'op' && trimLead.has((toks[0] as Token).value)) toks.shift();
  while (toks.length > 0) {
    const last = toks[toks.length - 1] as Token;
    if (last.kind === 'op' && trimTrail.has(last.value)) { toks.pop(); continue; }
    if (last.kind === 'op' && (last.value === ')' || last.value === ']' || last.value === '}')) {
      const open = last.value === ')' ? '(' : last.value === ']' ? '[' : '{';
      if (countValue(toks, last.value) > countValue(toks, open)) { toks.pop(); continue; }
    }
    break;
  }
  while (toks.length > 0) {
    const first = toks[0] as Token;
    if (first.kind === 'op' && (first.value === '(' || first.value === '[' || first.value === '{')) {
      const close = first.value === '(' ? ')' : first.value === '[' ? ']' : '}';
      if (countValue(toks, close) < countValue(toks, first.value)) { toks.shift(); continue; }
    }
    break;
  }
  if (toks.length === 0) return null;
  // A bare '.' token means initials/sentence punctuation, not math.
  if (toks.some((t) => t.kind === 'op' && t.value === '.')) return null;
  // Dates and chained plain fractions (12/05/2024) stay text.
  const slashCount = countValue(toks, '/');
  if (slashCount >= 2 && toks.every((t) => t.kind === 'number' || t.value === '/')) return null;
  if (slashCount >= 2 && toks.filter((t) => t.value === '/').length >= 2 && !toks.some((t) => t.value === '(')) return null;
  if (countValue(toks, '(') !== countValue(toks, ')')) return null;
  if (countValue(toks, '[') !== countValue(toks, ']')) return null;
  if (countValue(toks, '{') !== countValue(toks, '}')) return null;
  if (countValue(toks, '|') % 2 !== 0) return null;

  // B2: nesting-depth cap. Bail out so convertChunk emits the original text
  // instead of recursing (parseOperand/convertTokens) hundreds of levels.
  let nesting = 0;
  let maxNesting = 0;
  for (const tk of toks) {
    if (tk.value === '(' || tk.value === '[' || tk.value === '{') nesting += 1;
    else if (tk.value === ')' || tk.value === ']' || tk.value === '}') nesting = Math.max(0, nesting - 1);
    if (nesting > maxNesting) maxNesting = nesting;
  }
  if (maxNesting > MAX_DEPTH) return null;

  // B1: hyphen dates/ranges are not subtraction. An all-numeric hyphen chain
  // (2024-01-15, 9-10, 6-12), a 4-digit-year-led hyphen sequence, or any
  // digit-digit hyphen without surrounding spaces stays text. A spaced
  // numeric subtraction with '=' (5 - 3 = ?) is still math, as are var-digit
  // hyphens (x - 5, y-2 inside a fraction).
  const rawHasEquals = raw.some((tk) => tk.value === '=');
  const allNumericHyphen =
    toks.length >= 3 &&
    toks.every((tk) => tk.kind === 'number' || tk.value === '-') &&
    toks.some((tk) => tk.value === '-');
  const yearLedHyphen =
    toks[0]?.kind === 'number' && /^\d{4}$/.test((toks[0] as Token).value) && toks[1]?.value === '-';
  if ((allNumericHyphen || yearLedHyphen) && !rawHasEquals) return null;
  for (let i = 1; i < toks.length - 1; i += 1) {
    const hy = toks[i] as Token;
    const prev = toks[i - 1] as Token;
    const following = toks[i + 1] as Token;
    if (hy.value === '-' && prev.kind === 'number' && following.kind === 'number' && !hy.spaceBefore && !following.spaceBefore) {
      return null;
    }
  }

  const has = (pred: (t: Token) => boolean) => toks.some(pred);
  const operandCount = toks.filter(
    (t) => t.kind === 'number' || t.kind === 'var' || t.kind === 'func' || t.kind === 'symbol',
  ).length;

  if (toks.length === 1) {
    const only = toks[0] as Token;
    // A lone symbol (pi, infinity, theta ...) as a whole option is math.
    if (only.kind === 'symbol' && only.value !== '∫' && only.value !== '√') {
      return { latex: SYMBOL_LATEX[only.value] ?? only.value, core: toks };
    }
    return null;
  }

  let strong = false;
  if (has((t) => t.value === '∫' || t.value === '√')) strong = true;
  if (has((t) => t.kind === 'func')) strong = true;
  if (has((t) => t.kind === 'op' && (t.value === '^' || t.value === '_'))) strong = true;
  // N1: a bare single-letter/single-letter slash pair (Y/N, M/F, a/b alone)
  // is not by itself a strong signal; it still converts inside a larger run
  // carrying another signal (e.g. a/b = c). Numeric/parenthesised stay strong.
  const isBareLetterSlashPair =
    toks.length === 3 && toks[0]?.kind === 'var' && toks[1]?.value === '/' && toks[2]?.kind === 'var';
  if (slashCount === 1 && !isBareLetterSlashPair) strong = true;
  if (has((t) => t.kind === 'symbol')) strong = true;
  if (countValue(toks, '|') >= 2) strong = true;
  const eqIdx = toks.findIndex((t) => t.value === '=');
  if (eqIdx > 0 && eqIdx < toks.length - 1) strong = true;
  // Operator between operands: "x + 5", "3x - 4" (implicit digit*var counts).
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i] as Token;
    if (t.kind === 'op' && ['+', '-', '*', '×', '÷', '±'].includes(t.value) && i > 0 && i < toks.length - 1) strong = true;
    const nextTok = toks[i + 1];
    if (nextTok && !nextTok.spaceBefore && t.kind === 'number' && nextTok.kind === 'var') strong = true;
  }
  // Parenthesised expression containing an operator.
  for (let i = 0; i < toks.length; i += 1) {
    if ((toks[i] as Token).value !== '(') continue;
    const match = findMatching(toks, i, '(', ')');
    if (match > i + 1 && toks.slice(i + 1, match).some((t) => t.kind === 'op')) strong = true;
  }
  if (!strong) return null;
  if (operandCount === 0) return null;
  // Slash needs an operand on both sides.
  if (slashCount >= 1) {
    const slashIdx = toks.findIndex((t) => t.value === '/');
    const before = toks[slashIdx - 1];
    const after = toks[slashIdx + 1];
    if (!before || !after) return null;
    if (before.value === '(' || before.value === '=') return null;
  }
  const latex = convertTokens(toks);
  if (latex === null || latex === '') return null;
  return { latex, core: toks };
}

function convertChunk(chunk: string): string {
  if (chunk.length > MAX_SEGMENT_LENGTH) return chunk;
  const tokens = tokenize(chunk);
  let result = '';
  let cursor = 0;
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i] as Token;
    if (tok.kind === 'word' || tok.kind === 'other') {
      result += chunk.slice(cursor, tok.end);
      cursor = tok.end;
      i += 1;
      continue;
    }
    let j = i;
    while (j < tokens.length) {
      const t = tokens[j] as Token;
      if (t.kind === 'word' || t.kind === 'other') break;
      j += 1;
    }
    const run = tokens.slice(i, j);
    const last = run[run.length - 1] as Token;
    // N1: a run starting with '/' right after a word/number char is a URL or
    // path tail (http://example.com/a/b), not a fraction.
    const firstRunTok = run[0] as Token;
    const prevChar = firstRunTok.start > 0 ? (chunk[firstRunTok.start - 1] as string) : '';
    const isPathTail =
      firstRunTok.value === '/' &&
      (isDigit(prevChar) || isAsciiLetter(prevChar) || LETTER_RE.test(prevChar));
    const converted = isPathTail ? null : convertRun(run);
    if (converted) {
      const first = converted.core[0] as Token;
      const coreLast = converted.core[converted.core.length - 1] as Token;
      result += chunk.slice(cursor, first.start) + '$' + converted.latex + '$';
      cursor = coreLast.end;
    } else {
      result += chunk.slice(cursor, last.end);
      cursor = last.end;
    }
    i = j;
  }
  result += chunk.slice(cursor);
  return result;
}

/**
 * Returns text with plain-text math wrapped in $...$ markers, ready for a
 * splitter that already understands $...$/$$...$$. HTML tags (quote-aware
 * split, N2) and existing math segments are passed through untouched.
 * Segments containing a stray unmatched '$' are left unchanged (B3), and
 * any internal error falls back to the original text (B2).
 */
export function convertPlainMath(text: string): string {
  if (!text) return text;
  try {
    return text
      .split(/(<(?:[^>"']|"[^"]*"|'[^']*')*>)/g)
      .map((part) => {
        if (part.startsWith('<')) return part;
        if (part.length > MAX_SEGMENT_LENGTH) return part;
        return part
          .split(/(\$\$[\s\S]*?\$\$|\$[\s\S]*?\$)/g)
          .map((seg, idx) => {
            if (idx % 2 === 1) return seg;
            // B3: a stray unmatched '$' would re-pair with an inserted marker
            // when the caller re-splits, eating prose as math. Skip it.
            if (seg.includes('$')) return seg;
            return convertChunk(seg);
          })
          .join('');
      })
      .join('');
  } catch {
    return text;
  }
}
