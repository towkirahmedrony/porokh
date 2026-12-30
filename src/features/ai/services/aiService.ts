import { supabase } from '@/shared/lib/supabase';
import { resolveApiBaseUrl } from '@/shared/lib/apiConfig';
import { getDeviceId } from '@/shared/utils/device';
import { getNativeVersion } from '@/shared/utils/nativeVersion';
import type { AppLanguage } from '@/shared/i18n/messages';
import { createSseParser } from '../utils/sse';

/**
 * এআই চ্যাট এন্ডপয়েন্ট
 * পাথ: /ai/chat
 */
/**
 * The backend agent spends up to 25s on tool-calling turns; the shared 15s
 * axios timeout would abort the request while the server is still working.
 */
const CHAT_TIMEOUT_MS = 35_000;
const APP_VERSION = import.meta.env.VITE_APP_VERSION || '1.0.0';

export interface ChatImagePayload {
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
  data_url: string;
}

export interface ChatImageRecord {
  url: string;
  mime_type?: string;
  public_id?: string;
}

export interface ChatStreamResult {
  reply: string;
  sessionId: string | null;
  images: ChatImageRecord[];
  stopped: boolean;
}

export class ChatRequestError extends Error {
  readonly status?: number;
  /** True when the failure arrived after part of the reply was already shown. */
  readonly partial: boolean;

  constructor(message: string, status?: number, partial = false) {
    super(message);
    this.name = 'ChatRequestError';
    this.status = status;
    this.partial = partial;
  }
}

export const readChatImages = (value: unknown): ChatImageRecord[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const record = item as { url?: unknown; mime_type?: unknown; public_id?: unknown };
      if (typeof record.url !== 'string' || !record.url.trim()) return null;
      return {
        url: record.url,
        ...(typeof record.mime_type === 'string' ? { mime_type: record.mime_type } : {}),
        ...(typeof record.public_id === 'string' ? { public_id: record.public_id } : {}),
      };
    })
    .filter((item): item is ChatImageRecord => Boolean(item));
};

export const streamChatMessage = async (
  payload: {
    message: string;
    subjectId?: string | null;
    sessionId?: string | null;
    lang?: AppLanguage;
    /** Question photos and screenshots; the backend validates them before Kado. */
    images?: ChatImagePayload[];
  },
  options: {
    signal?: AbortSignal;
    onSession?: (sessionId: string) => void;
    onDelta?: (text: string) => void;
  } = {}
): Promise<ChatStreamResult> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    'x-app-version': APP_VERSION,
    'x-device-id': getDeviceId(),
  };

  try {
    const nativeVersion = await getNativeVersion();
    if (nativeVersion) headers['x-native-version'] = nativeVersion;
  } catch {
    // Native version is best-effort, same as the shared apiClient.
  }

  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
  } catch {
    // Unauthenticated requests are rejected by the API with 401.
  }

  const controller = new AbortController();
  let timedOut = false;
  const onCallerAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) controller.abort();
    else options.signal.addEventListener('abort', onCallerAbort, { once: true });
  }
  let timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, CHAT_TIMEOUT_MS);
  const resetTimer = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, CHAT_TIMEOUT_MS);
  };

  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;

  try {
    const response = await fetch(`${resolveApiBaseUrl()}/ai/chat`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...payload, stream: true }),
      signal: controller.signal,
    });

    if (!response.ok || !response.body) {
      let message = '';
      try {
        const body = await response.json();
        if (body && typeof body.message === 'string') message = body.message;
      } catch {
        // Non-JSON error body; fall through to the generic message.
      }
      throw new ChatRequestError(message || 'Request failed', response.status);
    }

    const result: ChatStreamResult = {
      reply: '',
      sessionId: payload.sessionId ?? null,
      images: [],
      stopped: false,
    };

    let sawDone = false;
    const parser = createSseParser(({ event, data }) => {
      let parsed: Record<string, unknown> = {};
      try {
        const value = JSON.parse(data);
        if (value && typeof value === 'object') parsed = value as Record<string, unknown>;
      } catch {
        return;
      }

      if (event === 'meta') {
        if (typeof parsed.sessionId === 'string' && parsed.sessionId) {
          result.sessionId = parsed.sessionId;
          options.onSession?.(parsed.sessionId);
        }
      } else if (event === 'delta') {
        if (typeof parsed.text === 'string' && parsed.text) {
          result.reply += parsed.text;
          options.onDelta?.(parsed.text);
        }
      } else if (event === 'done') {
        sawDone = true;
        if (typeof parsed.reply === 'string' && parsed.reply) result.reply = parsed.reply;
        if (typeof parsed.sessionId === 'string' && parsed.sessionId) result.sessionId = parsed.sessionId;
        result.images = readChatImages(parsed.images);
        result.stopped = Boolean(parsed.stopped);
      } else if (event === 'error') {
        const message = typeof parsed.message === 'string' ? parsed.message : 'Request failed';
        const status = typeof parsed.status === 'number' ? parsed.status : undefined;
        // The stream was cut off after some text: keep what arrived and surface
        // the error as retryable instead of discarding the partial reply.
        throw new ChatRequestError(message, status, Boolean(parsed.partial));
      }
    });

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      resetTimer();
      parser.push(decoder.decode(value, { stream: true }));
    }
    parser.push(decoder.decode());
    parser.flush();

    // The connection closed before the server finished the reply.
    if (!sawDone) throw new ChatRequestError('The reply was cut off', 502, true);

    return result;
  } catch (error) {
    if (
      (error instanceof DOMException && error.name === 'AbortError') ||
      (error instanceof Error && error.name === 'AbortError')
    ) {
      if (options.signal?.aborted) throw error;
      throw new ChatRequestError(timedOut ? 'timeout' : 'aborted', 0);
    }
    if (error instanceof TypeError) {
      throw new ChatRequestError(error.message || 'network error', 0);
    }
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', onCallerAbort);
    if (reader) {
      void reader.cancel().catch(() => undefined);
    }
  }
};
