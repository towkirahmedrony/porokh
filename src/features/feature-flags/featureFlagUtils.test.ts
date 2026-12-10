import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { buildFlagMap, isFlagEnabled } from './featureFlagUtils.ts';

describe('buildFlagMap', () => {
  test('server list becomes a key lookup', () => {
    assert.deepEqual(
      buildFlagMap([
        { key: 'exam_module', enabled: true },
        { key: 'ai_chat', enabled: false },
      ]),
      { exam_module: true, ai_chat: false },
    );
  });

  test('missing/empty payload becomes an empty map', () => {
    assert.deepEqual(buildFlagMap(null), {});
    assert.deepEqual(buildFlagMap(undefined), {});
    assert.deepEqual(buildFlagMap([]), {});
  });

  test('only literal true counts as enabled', () => {
    const map = buildFlagMap([{ key: 'a', enabled: true }, { key: 'b', enabled: false }]);
    assert.equal(map.a, true);
    assert.equal(map.b, false);
  });
});

describe('isFlagEnabled', () => {
  test('fail closed: unknown flag or no data reads as off', () => {
    assert.equal(isFlagEnabled({ exam_module: true }, 'exam_module'), true);
    assert.equal(isFlagEnabled({ exam_module: true }, 'missing'), false);
    assert.equal(isFlagEnabled(undefined, 'exam_module'), false);
    assert.equal(isFlagEnabled(null, 'exam_module'), false);
    assert.equal(isFlagEnabled({}, 'exam_module'), false);
  });
});
