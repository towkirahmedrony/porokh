import test from 'node:test';
import assert from 'node:assert/strict';
import { convertPlainMath } from './plainMath';

test('integral with flat limits (screenshot)', () => {
  const out = convertPlainMath('∫ _0^10 |x - 5|dx এর মান কত?');
  assert.ok(out.includes('$\\int_{0}^{10}'), out);
  assert.ok(out.includes('|x - 5|'), out);
  assert.ok(out.includes('dx'), out);
  assert.ok(out.endsWith('এর মান কত?'), out);
  assert.ok(!out.includes('∫'), out);
});

test('integral without spaces', () => {
  assert.equal(convertPlainMath('∫0^10'), '$\\int_{0}^{10}$');
});

test('parenthesised fraction in a Bengali sentence (screenshot)', () => {
  const out = convertPlainMath('x + (1)/(x) এর গুরুমান (maximum value) কোনটি?');
  assert.equal(out, '$x + \\frac{1}{x}$ এর গুরুমান (maximum value) কোনটি?');
});

test('fraction option (screenshot)', () => {
  assert.equal(convertPlainMath('(25)/(2)'), '$\\frac{25}{2}$');
});

test('standalone numeric and variable fractions', () => {
  assert.equal(convertPlainMath('1/2'), '$\\frac{1}{2}$');
  assert.equal(convertPlainMath('a/b'), 'a/b');
  assert.equal(convertPlainMath('উত্তর: (x+1)/(y-2)'), 'উত্তর: $\\frac{x + 1}{y - 2}$');
});

test('powers, subscripts and plain formula', () => {
  assert.equal(convertPlainMath('x^2'), '$x^{2}$');
  assert.equal(convertPlainMath('x^{10}'), '$x^{10}$');
  assert.equal(convertPlainMath('a_n'), '$a_{n}$');
  assert.equal(convertPlainMath('x_1'), '$x_{1}$');
  const out = convertPlainMath('x^2 + 3x - 4 = 0 এর মূল কত?');
  assert.equal(out, '$x^{2} + 3 x - 4 = 0$ এর মূল কত?');
});

test('square root forms', () => {
  assert.equal(convertPlainMath('√x'), '$\\sqrt{x}$');
  assert.equal(convertPlainMath('√(x+1) এর মান'), '$\\sqrt{x + 1}$ এর মান');
  assert.equal(convertPlainMath('sqrt(x)'), '$\\sqrt{x}$');
});

test('unicode symbols', () => {
  assert.equal(convertPlainMath('π এর মান কত?'), '$\\pi$ এর মান কত?');
  assert.equal(convertPlainMath('x ≤ 5 হলে'), '$x \\le 5$ হলে');
  assert.equal(convertPlainMath('θ = 30°'), '$\\theta = 30 ^{\\circ}$');
});

test('existing $...$ segments are untouched, plain math after them converts', () => {
  assert.equal(convertPlainMath('$x^2$ এবং x^2'), '$x^2$ এবং $x^{2}$');
  assert.equal(convertPlainMath('$$a/b$$'), '$$a/b$$');
});

test('plain Bengali and English prose unchanged', () => {
  const bn = 'এটি একটি বাংলা বাক্য। কোনো গণিত নেই।';
  assert.equal(convertPlainMath(bn), bn);
  const en = 'What is the maximum value of this function?';
  assert.equal(convertPlainMath(en), en);
});

test('slashes in words, URLs and dates unchanged', () => {
  const s = 'and/or দেখুন https://example.com/path 12/05/2024';
  assert.equal(convertPlainMath(s), s);
});

test('HTML tags are passed through untouched', () => {
  assert.equal(convertPlainMath('<b>x^2</b>'), '<b>$x^{2}$</b>');
  assert.equal(convertPlainMath('<span title="1/2">শব্দ</span>'), '<span title="1/2">শব্দ</span>');
});

test('conservative misses stay text', () => {
  assert.equal(convertPlainMath('শুধু একটি সংখ্যা 5 আছে'), 'শুধু একটি সংখ্যা 5 আছে');
  assert.equal(convertPlainMath('কোনো একটি চলক x'), 'কোনো একটি চলক x');
});

test('B1: hyphen dates and ranges stay text', () => {
  assert.equal(convertPlainMath('তারিখ 2024-01-15'), 'তারিখ 2024-01-15');
  assert.equal(convertPlainMath('শ্রেণি 9-10 এর বই'), 'শ্রেণি 9-10 এর বই');
  assert.equal(convertPlainMath('Class 6-12'), 'Class 6-12');
});

test('B1: legit subtraction still converts', () => {
  assert.equal(convertPlainMath('x - 5'), '$x - 5$');
  assert.equal(convertPlainMath('x-5 এর মান'), '$x - 5$ এর মান');
  assert.equal(convertPlainMath('5 - 3 = ?'), '$5 - 3$ = ?');
});

test('B2: deeply nested parens do not throw and stay original', () => {
  const deep = '('.repeat(5000) + 'x^2' + ')'.repeat(5000);
  assert.doesNotThrow(() => convertPlainMath(deep));
  assert.equal(convertPlainMath(deep), deep);
  const nested = '('.repeat(100) + 'x + 1' + ')'.repeat(100);
  assert.equal(convertPlainMath(nested), nested);
});

test('B2: unbalanced parens and long segments do not throw', () => {
  const unbalanced = '('.repeat(50) + 'x + 1';
  assert.doesNotThrow(() => convertPlainMath(unbalanced));
  assert.ok(convertPlainMath(unbalanced).endsWith('$x + 1$'));
  const long = 'x^2 '.repeat(3000);
  assert.equal(convertPlainMath(long), long);
  const funcChain = 'sin '.repeat(100) + 'x';
  assert.doesNotThrow(() => convertPlainMath(funcChain));
  assert.equal(convertPlainMath(funcChain), funcChain);
});

test('B3: stray unmatched $ segment is not converted or re-paired', () => {
  const s = 'মূল্য $5 এবং x^2 এর মান';
  assert.equal(convertPlainMath(s), s);
});

test('N1: bare single-letter slash pairs stay text, larger runs convert', () => {
  assert.equal(convertPlainMath('Y/N উত্তর দাও'), 'Y/N উত্তর দাও');
  assert.equal(convertPlainMath('M/F'), 'M/F');
  assert.equal(convertPlainMath('a/b = c'), '$\\frac{a}{b} = c$');
  assert.equal(convertPlainMath('x^2 + a/b'), '$x^{2} + \\frac{a}{b}$');
});

test('N1: URL and path tails stay text', () => {
  assert.equal(convertPlainMath('http://example.com/a/b'), 'http://example.com/a/b');
  assert.equal(convertPlainMath('দেখুন https://example.com/path/1/2 এখন'), 'দেখুন https://example.com/path/1/2 এখন');
});

test('N2: quote-aware HTML tag split respects > inside attributes', () => {
  assert.equal(
    convertPlainMath('<span title="a>b 1/2">শব্দ x^2</span>'),
    '<span title="a>b 1/2">শব্দ $x^{2}$</span>',
  );
  const single = "<span title='a>b x^2'>শব্দ</span>";
  assert.equal(convertPlainMath(single), single);
});

test('N3: double sub/superscript rejects the run instead of bad KaTeX', () => {
  assert.equal(convertPlainMath('a_b_c'), 'a_b_c');
  assert.equal(convertPlainMath('x^2^3'), 'x^2^3');
  assert.equal(convertPlainMath('x_1^2'), '$x_{1}^{2}$');
});

test('N4: sin^2 x + cos^2 x = 1 converts', () => {
  assert.equal(
    convertPlainMath('sin^2 x + cos^2 x = 1'),
    '$\\sin^{2} x + \\cos^{2} x = 1$',
  );
});
