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
  assert.equal(convertPlainMath('a/b'), '$\\frac{a}{b}$');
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
