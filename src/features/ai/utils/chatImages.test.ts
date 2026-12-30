import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MAX_CHAT_IMAGES,
  MAX_CHAT_IMAGE_SOURCE_BYTES,
  createChatImageDraft,
  toChatImagePayload,
  validateChatImageFile,
} from './chatImages.ts';

test('only JPEG, PNG and WebP photos are accepted', () => {
  assert.equal(validateChatImageFile({ type: 'image/jpeg', size: 1000 }, 0), null);
  assert.equal(validateChatImageFile({ type: 'image/png', size: 1000 }, 0), null);
  assert.equal(validateChatImageFile({ type: 'image/webp', size: 1000 }, 0), null);
  assert.equal(validateChatImageFile({ type: 'image/svg+xml', size: 1000 }, 0), 'ai.imageUnsupported');
  assert.equal(validateChatImageFile({ type: 'application/pdf', size: 1000 }, 0), 'ai.imageUnsupported');
  assert.equal(validateChatImageFile({ type: 'image/png', size: 0 }, 0), 'ai.imageUnsupported');
});

test('the image count and the raw source size are capped', () => {
  assert.equal(validateChatImageFile({ type: 'image/png', size: 1000 }, MAX_CHAT_IMAGES), 'ai.imageLimit');
  assert.equal(
    validateChatImageFile({ type: 'image/png', size: MAX_CHAT_IMAGE_SOURCE_BYTES + 1 }, 0),
    'ai.imageTooLarge',
  );
});

test('a draft is sent as the exact payload the backend validates', async () => {
  const dataUrl = 'data:image/png;base64,iVBORw0KGgo=';
  const file = {
    type: 'image/png',
    size: 8,
    arrayBuffer: async () => new ArrayBuffer(8),
  } as unknown as File;

  // FileReader is browser-only, so readFile is stubbed through the global it uses.
  const original = globalThis.FileReader;
  globalThis.FileReader = class {
    result: string | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    readAsDataURL() {
      this.result = dataUrl;
      this.onload?.();
    }
  } as unknown as typeof FileReader;

  try {
    const draft = await createChatImageDraft(file);
    assert.equal(draft.mimeType, 'image/png');
    assert.equal(draft.dataUrl, dataUrl);
    assert.deepEqual(toChatImagePayload(draft), { mime_type: 'image/png', data_url: dataUrl });
  } finally {
    globalThis.FileReader = original;
  }
});
