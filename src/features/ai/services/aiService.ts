import apiClient from '@/shared/lib/apiClient';
import type { AppLanguage } from '@/shared/i18n/messages';

/**
 * এআই চ্যাট এন্ডপয়েন্ট
 * পাথ: /ai/chat
 */
/**
 * The backend agent spends up to 25s on tool-calling turns; the shared 15s
 * axios timeout would abort the request while the server is still working.
 */
const CHAT_TIMEOUT_MS = 35_000;

export interface ChatImagePayload {
  mime_type: 'image/jpeg' | 'image/png' | 'image/webp';
  data_url: string;
}

export const sendChatMessage = async (payload: {
  message: string;
  subjectId?: string | null;
  sessionId?: string | null;
  lang?: AppLanguage;
  /** Question photos and screenshots; the backend validates them before Kado.**/
  images?: ChatImagePayload[];
}) => {
  const response = await apiClient.post('/ai/chat', payload, { timeout: CHAT_TIMEOUT_MS });
  return response.data.data;
};
