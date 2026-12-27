import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeImageUrl, optimizeQuestionImage } from './imageUrl';

test('a Cloudinary upload URL gets a delivery transformation', () => {
  const url =
    'https://res.cloudinary.com/demo/image/upload/v1700000000/questions/q1.png';
  assert.equal(
    optimizeQuestionImage(url),
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_720/v1700000000/questions/q1.png'
  );
});

test('the width is capped and the DPR is bounded', () => {
  const url = 'https://res.cloudinary.com/demo/image/upload/q1.png';
  assert.match(optimizeImageUrl(url, { width: 400, dpr: 2 }), /w_800\//);
  assert.match(optimizeImageUrl(url, { width: 4000, dpr: 3 }), /w_1600\//);
});

test('an already transformed URL is left alone', () => {
  const url =
    'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_400/q1.png';
  assert.equal(optimizeImageUrl(url), url);
});

test('local and third-party URLs are untouched', () => {
  assert.equal(optimizeImageUrl('/logos/du.png'), '/logos/du.png');
  assert.equal(optimizeImageUrl('https://example.com/a.png'), 'https://example.com/a.png');
});

test('empty input returns an empty string instead of throwing', () => {
  assert.equal(optimizeImageUrl(null), '');
  assert.equal(optimizeImageUrl(undefined), '');
  assert.equal(optimizeImageUrl('   '), '');
});
