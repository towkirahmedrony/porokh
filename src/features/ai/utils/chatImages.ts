import type { AppMessageKey } from '@/shared/i18n/messages';

/**
 * Images attached to one Piku question.
 *
 * Kado takes images as an inline base64 data URL and caps the whole request
 * body at 2 MiB, so the client keeps the same limits the backend enforces:
 * JPEG/PNG/WebP only, one megabyte per image, two images per question.
 * A phone photo is usually much larger than that, so anything heavy is
 * downscaled here before it is sent.
 */
export const MAX_CHAT_IMAGES = 2;
export const MAX_CHAT_IMAGE_BYTES = 1024 * 1024;
/** Raw file cap before downscaling; a phone photo or a full-page screenshot fits. */
export const MAX_CHAT_IMAGE_SOURCE_BYTES = 10 * 1024 * 1024;
export const CHAT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type ChatImageMimeType = (typeof CHAT_IMAGE_TYPES)[number];

/** Value for the file input's `accept` attribute. */
export const CHAT_IMAGE_ACCEPT = CHAT_IMAGE_TYPES.join(',');

/** Decoded size the client aims for, so two images plus the text stay under 2 MiB. */
const DOWNSCALE_TARGET_BYTES = 700_000;
const DOWNSCALE_STEPS: Array<[number, number]> = [
  [1600, 0.85],
  [1280, 0.7],
  [1024, 0.6],
];

export interface ChatImageDraft {
  id: string;
  mimeType: ChatImageMimeType;
  /** `data:image/...;base64,...` — exactly what the API receives. */
  dataUrl: string;
}

export const validateChatImageFile = (
  file: { type: string; size: number },
  existingCount: number,
): AppMessageKey | null => {
  if (existingCount >= MAX_CHAT_IMAGES) return 'ai.imageLimit';
  if (!(CHAT_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'ai.imageUnsupported';
  if (file.size <= 0) return 'ai.imageUnsupported';
  if (file.size > MAX_CHAT_IMAGE_SOURCE_BYTES) return 'ai.imageTooLarge';
  return null;
};

export const readChatImageFile = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Could not read the image'));
    reader.readAsDataURL(file);
  });

const dataUrlBytes = (dataUrl: string): number => {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((base64.length * 3) / 4);
};

/** Draws the photo onto a smaller canvas and returns a JPEG data URL. */
const shrinkImage = async (file: File, maxEdge: number, quality: number): Promise<string | null> => {
  try {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return null;
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    // JPEG has no alpha; a white base keeps textbook pages white instead of black.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return null;
  }
};

export class ChatImageTooLargeError extends Error {
  constructor() {
    super('Image is too large');
    this.name = 'ChatImageTooLargeError';
  }
}

export const createChatImageDraft = async (file: File): Promise<ChatImageDraft> => {
  let dataUrl = await readChatImageFile(file);
  let mimeType = file.type as ChatImageMimeType;

  if (dataUrlBytes(dataUrl) > DOWNSCALE_TARGET_BYTES) {
    for (const [maxEdge, quality] of DOWNSCALE_STEPS) {
      const shrunk = await shrinkImage(file, maxEdge, quality);
      if (!shrunk) break;
      dataUrl = shrunk;
      mimeType = 'image/jpeg';
      if (dataUrlBytes(dataUrl) <= DOWNSCALE_TARGET_BYTES) break;
    }
  }

  // Still too large after every step: say so instead of sending a body Kado rejects.
  if (dataUrlBytes(dataUrl) > MAX_CHAT_IMAGE_BYTES) throw new ChatImageTooLargeError();

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    mimeType,
    dataUrl,
  };
};

/** The shape the backend expects in `images[]`. */
export const toChatImagePayload = (draft: ChatImageDraft) => ({
  mime_type: draft.mimeType,
  data_url: draft.dataUrl,
});
