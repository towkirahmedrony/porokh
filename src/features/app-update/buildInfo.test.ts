import test from 'node:test';
import assert from 'node:assert/strict';

import {
  currentBuild,
  describeBuild,
  isSameBuild,
  normalizeBuildInfo,
} from './buildInfo.ts';

test('normalizeBuildInfo keeps a complete identity untouched', () => {
  const build = normalizeBuildInfo({
    version: '1.2.3',
    buildId: 'abc1234-2026-01-01T00:00:00.000Z',
    channel: 'staging-android',
    builtAt: '2026-01-01T00:00:00.000Z',
  });

  assert.equal(build.version, '1.2.3');
  assert.equal(build.channel, 'staging-android');
  assert.equal(build.buildId, 'abc1234-2026-01-01T00:00:00.000Z');
});

test('normalizeBuildInfo never throws on missing or malformed input', () => {
  for (const input of [undefined, {}, { version: 42, buildId: null }]) {
    const build = normalizeBuildInfo(input as never);
    assert.equal(build.version, '0.0.0');
    assert.equal(build.buildId, 'dev');
    assert.equal(build.channel, 'production-android');
    assert.equal(build.builtAt, '');
    assert.equal(build.revision, 0);
  }
});

test('normalizeBuildInfo keeps a valid revision and discards invalid ones', () => {
  assert.equal(normalizeBuildInfo({ revision: 200 }).revision, 200);
  assert.equal(normalizeBuildInfo({ revision: '201' } as never).revision, 201);

  for (const revision of [0, -1, 1.5, 'abc', '0', null, undefined]) {
    assert.equal(
      normalizeBuildInfo({ revision } as never).revision,
      0,
      `revision ${String(revision)} should normalise to 0`
    );
  }
});

test('currentBuild falls back to a dev identity outside a build', () => {
  // The Vite define is not present under tsx, which is exactly the fallback path.
  const build = currentBuild();
  assert.equal(build.buildId, 'dev');
  assert.equal(build.version, '0.0.0');
});

test('describeBuild shortens the build id and hides the dev marker', () => {
  assert.equal(
    describeBuild(
      normalizeBuildInfo({ version: '1.0.0', buildId: 'abcdef123456-2026' })
    ),
    '1.0.0 (abcdef1)'
  );
  assert.equal(describeBuild(normalizeBuildInfo({ version: '1.0.0' })), '1.0.0');
});

test('isSameBuild refuses to treat two dev builds as identical', () => {
  const dev = normalizeBuildInfo(undefined);
  const real = normalizeBuildInfo({ version: '1.0.0', buildId: 'abc' });

  assert.equal(isSameBuild(dev, dev), false);
  assert.equal(isSameBuild(real, { ...real }), true);
  assert.equal(isSameBuild(real, { ...real, buildId: 'other' }), false);
});
