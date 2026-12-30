import {
  ChangeEvent,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  BookOpen,
  Bot,
  ChevronDown,
  History,
  ImageOff,
  ImagePlus,
  Info,
  Loader2,
  MessageCircle,
  RefreshCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  User,
  X,
} from 'lucide-react';

import {
  ChatRequestError,
  readChatImages,
  streamChatMessage,
  type ChatImagePayload,
  type ChatImageRecord,
} from '../services/aiService';
import {
  CHAT_IMAGE_ACCEPT,
  ChatImageTooLargeError,
  createChatImageDraft,
  validateChatImageFile,
  type ChatImageDraft,
} from '../utils/chatImages';
import { MarkdownReply } from '../components/MarkdownReply';
import { useSubjects } from '@/features/exam/hooks/useSubjects';
import type { Subject } from '../types/ai';
import { useAuth } from '../../auth/hooks/useAuth';
import { supabase } from '@/shared/lib/supabase';
import { useLanguage } from '@/shared/i18n/LanguageProvider';
import { pickLang } from '@/shared/i18n/localize';
import { LOCALE_BY_LANGUAGE, type AppLanguage, type AppMessageKey } from '@/shared/i18n/messages';

type ChatRole = 'user' | 'assistant' | 'system';
type ChatMessageStatus = 'sent' | 'failed';

interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  status: ChatMessageStatus;
  createdAt: number;
  /** Durable image URLs in history, or local data URLs while a send is in flight. */
  images?: ChatImageRecord[];
  /** Localized failure text shown with the retry action. */
  error?: string;
  /** True while the assistant reply is still streaming in. */
  streaming?: boolean;
}

interface ChatSession {
  id: string;
  title: string;
  subjectId: string | null;
  createdAt: string | null;
  lastActiveAt: string | null;
}

interface AiSessionRow {
  id: string | null;
  session_title: string | null;
  subject_id: string | null;
  created_at: string | null;
  last_active_at: string | null;
}

interface AiMessageRow {
  id: string | null;
  role: string | null;
  content: string | null;
  images?: unknown;
  created_at: string | null;
}

const MAX_MESSAGE_LENGTH = 1200;
const SESSION_LIMIT = 40;
/** ~6 lines of the composer textarea (leading-6 = 24px). */
const MAX_TEXTAREA_HEIGHT = 144;
const MIN_TEXTAREA_HEIGHT = 44;
const IMAGE_HISTORY_MARKERS = new Set(['[ছবি]', '[image]']);
const DATA_URL_IMAGE_PATTERN = /^data:(image\/(?:jpeg|png|webp));base64,/;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

const toStringOrNull = (value: unknown): string | null => {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
};

const createId = (): string => {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }

  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
};

const toTimestamp = (value: string | null): number => {
  if (!value) return Date.now();

  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : Date.now();
};

const toSafeRole = (role: string | null): ChatRole => {
  if (role === 'user' || role === 'assistant' || role === 'system') {
    return role;
  }

  return 'assistant';
};

const isImageMarker = (content: string): boolean => IMAGE_HISTORY_MARKERS.has(content.trim());

const toImagePayloads = (images?: ChatImageRecord[]): ChatImagePayload[] => {
  if (!images) return [];
  const payloads: ChatImagePayload[] = [];
  for (const image of images) {
    const match = DATA_URL_IMAGE_PATTERN.exec(image.url);
    if (match) {
      payloads.push({
        mime_type: match[1] as ChatImagePayload['mime_type'],
        data_url: image.url,
      });
    }
  }
  return payloads;
};

const getSafeErrorMessage = (
  error: unknown,
  t: (key: AppMessageKey) => string
): string => {
  if (error instanceof ChatRequestError) {
    if (error.status === 429) return t('ai.errorLimit');
    if (error.status === 401) return t('ai.errorSessionExpired');
    if (error.status && error.status >= 400 && error.status < 500) {
      if (error.message && error.message !== 'Request failed') return error.message;
      return t('ai.errorGeneric');
    }
    if (error.status && error.status >= 500) return t('ai.errorGeneric');
    return t('ai.errorNetwork');
  }

  if (error instanceof Error) {
    const message = error.message.toLowerCase();

    if (message.includes('network') || message.includes('fetch') || message.includes('timeout')) {
      return t('ai.errorNetwork');
    }

    if (message.includes('unauthorized') || message.includes('401')) {
      return t('ai.errorSessionExpired');
    }

    if (message.includes('quota') || message.includes('limit') || message.includes('429')) {
      return t('ai.errorLimit');
    }
  }

  return t('ai.errorGeneric');
};

const formatTime = (timestamp: number, language: AppLanguage): string => {
  return new Intl.DateTimeFormat(LOCALE_BY_LANGUAGE[language], {
    hour: 'numeric',
    minute: '2-digit',
  }).format(timestamp);
};

const formatSessionDate = (value: string | null, language: AppLanguage): string => {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat(LOCALE_BY_LANGUAGE[language], {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
};

const mapSessionRow = (row: unknown): ChatSession | null => {
  if (!isRecord(row)) return null;

  const id = toStringOrNull(row.id);
  if (!id) return null;

  return {
    id,
    title: toStringOrNull(row.session_title) ?? '',
    subjectId: toStringOrNull(row.subject_id),
    createdAt: toStringOrNull(row.created_at),
    lastActiveAt: toStringOrNull(row.last_active_at),
  };
};

const mapMessageRow = (row: unknown): ChatMessage | null => {
  if (!isRecord(row)) return null;

  const id = toStringOrNull(row.id);
  const content = toStringOrNull(row.content);
  const createdAt = toStringOrNull(row.created_at);

  if (!id || !content) return null;

  const images = readChatImages(row.images);

  return {
    id,
    role: toSafeRole(toStringOrNull(row.role)),
    content,
    status: 'sent',
    createdAt: toTimestamp(createdAt),
    ...(images.length > 0 ? { images } : {}),
  };
};

const fetchChatSessions = async (userId: string): Promise<ChatSession[]> => {
  const { data, error } = await supabase
    .from('ai_chat_sessions')
    .select('id, session_title, subject_id, created_at, last_active_at')
    .eq('user_id', userId)
    .order('last_active_at', { ascending: false })
    .limit(SESSION_LIMIT);

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as AiSessionRow[])
    .map(mapSessionRow)
    .filter((session): session is ChatSession => Boolean(session));
};

const fetchChatMessages = async (sessionId: string): Promise<ChatMessage[]> => {
  const { data, error } = await supabase
    .from('ai_chat_messages')
    .select('id, role, content, images, created_at')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });

  if (error) {
    throw new Error(error.message);
  }

  return ((data ?? []) as AiMessageRow[])
    .map(mapMessageRow)
    .filter((message): message is ChatMessage => Boolean(message));
};

const deleteChatSession = async (userId: string, sessionId: string): Promise<void> => {
  const { error: messagesError } = await supabase
    .from('ai_chat_messages')
    .delete()
    .eq('session_id', sessionId);

  if (messagesError) {
    throw new Error(messagesError.message);
  }

  const { error: sessionError } = await supabase
    .from('ai_chat_sessions')
    .delete()
    .eq('id', sessionId)
    .eq('user_id', userId);

  if (sessionError) {
    throw new Error(sessionError.message);
  }
};

const ThinkingIndicator = ({ label }: { label: string }) => (
  <div
    role="status"
    aria-live="polite"
    aria-label={label}
    className="inline-flex items-center gap-1.5 py-2.5"
  >
    <span className="pk-thinking-dot" />
    <span className="pk-thinking-dot [animation-delay:0.18s]" />
    <span className="pk-thinking-dot [animation-delay:0.36s]" />
  </div>
);

const ChatImageThumb = ({
  src,
  alt,
  onOpen,
}: {
  src: string;
  alt: string;
  onOpen: () => void;
}) => {
  const { t } = useLanguage();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="flex max-w-[220px] items-center gap-2 rounded-2xl border border-border-color bg-surface px-3 py-2.5 text-xs text-text-secondary">
        <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t('ai.imageUnavailable')}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t('ai.viewImageAria')}
      className="block overflow-hidden rounded-2xl border border-border-color bg-surface transition active:scale-[0.99]"
    >
      <img
        src={src}
        alt={alt}
        onError={() => setFailed(true)}
        loading="lazy"
        decoding="async"
        className="max-h-44 max-w-[220px] object-contain"
      />
    </button>
  );
};

const AIChatPage = () => {
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const queryClient = useQueryClient();
  // Part of every chat query key: one account's chats must never be served
  // from another account's cache entry on the same device.
  const chatCacheUserId = user?.id ?? 'anonymous';

  const [selectedSubject, setSelectedSubject] = useState<Subject | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [isSubjectModalOpen, setIsSubjectModalOpen] = useState<boolean>(true);
  const [isHistoryOpen, setIsHistoryOpen] = useState<boolean>(false);
  const [sessionToDelete, setSessionToDelete] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState<string>('');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [attachments, setAttachments] = useState<ChatImageDraft[]>([]);
  const [imageError, setImageError] = useState<AppMessageKey | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Set the moment a send starts: two taps in the same frame would otherwise
  // both see isGenerating false and post the same question twice.
  const sendingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Session whose server messages have already been put on screen, so a
  // refetch of the same session never overwrites optimistic local messages.
  const hydratedSessionRef = useRef<string | null>(null);

  const userInitial = useMemo(() => {
    return user?.email?.trim()?.charAt(0)?.toUpperCase() || 'U';
  }, [user?.email]);

  // The subject list is the app-wide one (IndexedDB backed), not a second
  // per-screen fetch of the same rows.
  const {
    data: subjects = [],
    isLoading: isSubjectsLoading,
    isError: isSubjectsError,
    refetch: refetchSubjects,
    isFetching: isSubjectsFetching,
  } = useSubjects<Subject>();

  const subjectById = useMemo(() => {
    return new Map(subjects.map(subject => [subject.id, subject]));
  }, [subjects]);

  const {
    data: chatSessions = [],
    isLoading: isSessionsLoading,
    isError: isSessionsError,
    refetch: refetchSessions,
    isFetching: isSessionsFetching,
  } = useQuery({
    queryKey: ['aiChatSessions', chatCacheUserId],
    queryFn: () => fetchChatSessions(chatCacheUserId),
    enabled: Boolean(user),
    staleTime: 1000 * 30,
    retry: 2,
  });

  const {
    data: loadedMessages = [],
    isLoading: isMessagesLoading,
    isError: isMessagesError,
    refetch: refetchMessages,
    isFetching: isMessagesFetching,
  } = useQuery({
    queryKey: ['aiChatMessages', chatCacheUserId, activeSessionId],
    queryFn: () => fetchChatMessages(activeSessionId as string),
    enabled: Boolean(activeSessionId),
    staleTime: 1000 * 15,
    retry: 2,
  });

  const deleteSessionMutation = useMutation({
    mutationFn: (deletedSessionId: string) =>
      deleteChatSession(chatCacheUserId, deletedSessionId),
    onSuccess: async (_, deletedSessionId) => {
      if (activeSessionId === deletedSessionId) {
        abortRef.current?.abort();
        sendingRef.current = false;
        setIsGenerating(false);
        setActiveSessionId(null);
        setSessionId(null);
        setMessages([]);
        hydratedSessionRef.current = null;
      }

      setSessionToDelete(null);

      await queryClient.invalidateQueries({
        queryKey: ['aiChatSessions', chatCacheUserId],
      });
      await queryClient.removeQueries({
        queryKey: ['aiChatMessages', chatCacheUserId, deletedSessionId],
      });
    },
  });

  const canSendMessage =
    (Boolean(input.trim()) || attachments.length > 0) &&
    !isGenerating &&
    input.trim().length <= MAX_MESSAGE_LENGTH;

  const remainingCharacters = MAX_MESSAGE_LENGTH - input.length;
  const hasMessages = messages.length > 0;

  const scrollToLatestMessage = useCallback((instant = false) => {
    scrollRef.current?.scrollIntoView({
      behavior: instant ? 'auto' : 'smooth',
      block: 'end',
    });
  }, []);

  const resizeTextarea = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT);
    el.style.height = `${Math.max(next, MIN_TEXTAREA_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT ? 'auto' : 'hidden';
  }, []);

  // Account switch on a shared device: component state and the user's cached
  // chat queries must not survive, otherwise A's messages stay on screen for B.
  useEffect(() => {
    abortRef.current?.abort();
    sendingRef.current = false;
    setIsGenerating(false);
    setMessages([]);
    setActiveSessionId(null);
    setSessionId(null);
    setSelectedSubject(null);
    setAttachments([]);
    setImageError(null);
    setPreviewImage(null);
    hydratedSessionRef.current = null;
    queryClient.removeQueries({ queryKey: ['aiChatSessions', chatCacheUserId] });
    queryClient.removeQueries({ queryKey: ['aiChatMessages', chatCacheUserId] });
  }, [chatCacheUserId, queryClient]);

  useEffect(() => {
    scrollToLatestMessage(isGenerating);
  }, [messages, isGenerating, scrollToLatestMessage]);

  useEffect(() => {
    resizeTextarea();
  }, [input, resizeTextarea]);

  useEffect(() => {
    if (!activeSessionId || isMessagesLoading || isMessagesError) return;
    if (hydratedSessionRef.current === activeSessionId) return;

    hydratedSessionRef.current = activeSessionId;
    setMessages(loadedMessages);
    setSessionId(activeSessionId);
  }, [activeSessionId, isMessagesLoading, isMessagesError, loadedMessages]);

  useEffect(() => {
    if (!isSubjectModalOpen) {
      window.setTimeout(() => textareaRef.current?.focus(), 80);
    }
  }, [isSubjectModalOpen]);

  useEffect(() => {
    const handleEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;

      if (previewImage) {
        setPreviewImage(null);
        return;
      }

      if (sessionToDelete) {
        setSessionToDelete(null);
        return;
      }

      if (isHistoryOpen) {
        setIsHistoryOpen(false);
        return;
      }

      if (isSubjectModalOpen) {
        setIsSubjectModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [isHistoryOpen, isSubjectModalOpen, previewImage, sessionToDelete]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleSubjectSelect = useCallback(
    (subjectId: string) => {
      const subject = subjects.find(item => item.id === subjectId);

      if (!subject) return;

      const isChangingSubject = selectedSubject?.id !== subject.id;

      setSelectedSubject(subject);
      setIsSubjectModalOpen(false);

      if (isChangingSubject) {
        abortRef.current?.abort();
        sendingRef.current = false;
        setIsGenerating(false);
        hydratedSessionRef.current = null;
        setActiveSessionId(null);
        setSessionId(null);
        setMessages([]);
        setAttachments([]);
        setImageError(null);
      }
    },
    [selectedSubject?.id, subjects]
  );

  const handleOpenSession = useCallback(
    (session: ChatSession) => {
      if (sendingRef.current) {
        abortRef.current?.abort();
        sendingRef.current = false;
        setIsGenerating(false);
      }
      hydratedSessionRef.current = null;
      setMessages([]);
      setActiveSessionId(session.id);
      setSessionId(session.id);
      setInput('');
      setAttachments([]);
      setImageError(null);
      setIsHistoryOpen(false);

      if (session.subjectId) {
        const subject = subjectById.get(session.subjectId);
        if (subject) {
          setSelectedSubject(subject);
        }
      }
    },
    [subjectById]
  );

  const handleNewChat = useCallback(() => {
    abortRef.current?.abort();
    sendingRef.current = false;
    setIsGenerating(false);
    hydratedSessionRef.current = null;
    setActiveSessionId(null);
    setSessionId(null);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setImageError(null);
    setIsHistoryOpen(false);
    setIsSubjectModalOpen(true);
  }, []);

  const submitMessage = useCallback(
    async (messageText: string, retryMessageId?: string, images?: ChatImageRecord[]) => {
      const trimmedMessage = messageText.trim();
      const sentImages = images ?? [];

      // A photo with no caption is a valid question.
      if ((!trimmedMessage && sentImages.length === 0) || sendingRef.current) return;
      if (trimmedMessage.length > MAX_MESSAGE_LENGTH) return;

      const payloadImages = toImagePayloads(sentImages);
      if (!trimmedMessage && payloadImages.length === 0) return;

      sendingRef.current = true;
      setIsGenerating(true);
      const controller = new AbortController();
      abortRef.current = controller;

      const localMessageId = retryMessageId || createId();
      const assistantMessageId = createId();
      // Text already shown for this attempt, so a dropped connection keeps it.
      let streamedReply = '';

      if (retryMessageId) {
        setMessages(prev =>
          prev
            // A retry replaces the interrupted/failed reply from the last attempt.
            .filter(message => !(message.role === 'assistant' && message.status === 'failed'))
            .map(message =>
              message.id === retryMessageId
                ? { ...message, status: 'sent', error: undefined, createdAt: Date.now() }
                : message
            )
        );
      } else {
        setMessages(prev => [
          ...prev,
          {
            id: localMessageId,
            role: 'user',
            content: trimmedMessage,
            status: 'sent',
            createdAt: Date.now(),
            ...(sentImages.length > 0 ? { images: sentImages } : {}),
          },
        ]);
        setInput('');
        setAttachments([]);
        setImageError(null);
      }

      setMessages(prev => [
        ...prev,
        {
          id: assistantMessageId,
          role: 'assistant',
          content: '',
          status: 'sent',
          createdAt: Date.now(),
          streaming: true,
        },
      ]);

      const requestedSessionId = sessionId;
      // Updated as soon as the server names the session, so Stop/errors can
      // refresh the right thread even on the first message of a new chat.
      let activeSession = requestedSessionId;

      try {
        const result = await streamChatMessage(
          {
            message: trimmedMessage,
            subjectId: selectedSubject?.id ?? null,
            sessionId: requestedSessionId,
            lang: language,
            ...(payloadImages.length > 0 ? { images: payloadImages } : {}),
          },
          {
            signal: controller.signal,
            onSession: nextSessionId => {
              activeSession = nextSessionId;
              hydratedSessionRef.current = nextSessionId;
              setSessionId(nextSessionId);
              setActiveSessionId(nextSessionId);
            },
            onDelta: text => {
              streamedReply += text;
              setMessages(prev =>
                prev.map(message =>
                  message.id === assistantMessageId
                    ? { ...message, content: message.content + text }
                    : message
                )
              );
            },
          }
        );

        const finalReply = result.reply.trim();

        setMessages(prev =>
          prev.flatMap(message => {
            if (message.id === localMessageId) {
              return [
                {
                  ...message,
                  status: 'sent' as const,
                  error: undefined,
                  ...(result.images.length > 0 ? { images: result.images } : {}),
                },
              ];
            }
            if (message.id === assistantMessageId) {
              if (!finalReply) return [];
              return [{ ...message, content: result.reply, streaming: false }];
            }
            return [message];
          })
        );

        const nextSessionId = result.sessionId ?? requestedSessionId;
        if (nextSessionId) {
          hydratedSessionRef.current = nextSessionId;
          setSessionId(nextSessionId);
          setActiveSessionId(nextSessionId);
          await queryClient.invalidateQueries({
            queryKey: ['aiChatSessions', chatCacheUserId],
          });
          await queryClient.invalidateQueries({
            queryKey: ['aiChatMessages', chatCacheUserId, nextSessionId],
          });
        }
      } catch (error) {
        const aborted =
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError') ||
          (error instanceof Error && error.name === 'AbortError');

        if (aborted) {
          // Keep whatever text already arrived and unlock the composer.
          setMessages(prev =>
            prev.flatMap(message => {
              if (message.id === assistantMessageId) {
                return message.content.trim()
                  ? [{ ...message, streaming: false }]
                  : [];
              }
              return [message];
            })
          );
          if (activeSession) {
            void queryClient.invalidateQueries({
              queryKey: ['aiChatMessages', chatCacheUserId, activeSession],
            });
          }
        } else {
          const errorText = getSafeErrorMessage(error, t);
          // A reply cut off mid-stream keeps its partial text and offers retry.
          const partial =
            streamedReply.trim().length > 0 || (error instanceof ChatRequestError && error.partial);
          setMessages(prev =>
            prev.flatMap(message => {
              if (message.id === assistantMessageId) {
                if (partial && message.content.trim()) {
                  return [
                    {
                      ...message,
                      streaming: false,
                      status: 'failed' as const,
                      error: errorText,
                    },
                  ];
                }
                return [];
              }
              if (message.id === localMessageId) {
                if (partial) return [{ ...message, status: 'sent' as const, error: undefined }];
                return [{ ...message, status: 'failed' as const, error: errorText }];
              }
              return [message];
            })
          );
          if (activeSession) {
            hydratedSessionRef.current = activeSession;
            void queryClient.invalidateQueries({
              queryKey: ['aiChatMessages', chatCacheUserId, activeSession],
            });
          }
        }
      } finally {
        sendingRef.current = false;
        if (abortRef.current === controller) abortRef.current = null;
        setIsGenerating(false);
      }
    },
    [chatCacheUserId, language, queryClient, selectedSubject?.id, sessionId, t]
  );

  const handleSendMessage = useCallback(
    (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      if (sendingRef.current) return;
      const draftImages: ChatImageRecord[] = attachments.map(draft => ({
        url: draft.dataUrl,
        mime_type: draft.mimeType,
      }));
      void submitMessage(input, undefined, draftImages);
    },
    [attachments, input, submitMessage]
  );

  const handleStop = useCallback(() => {
    // Aborting rejects the stream right away; the catch/finally below keeps the
    // partial text and unlocks the composer in the same tick.
    abortRef.current?.abort();
  }, []);

  const handleRetryMessage = useCallback(
    (message: ChatMessage) => {
      if (message.role !== 'user' || message.status !== 'failed' || sendingRef.current) return;
      void submitMessage(message.content, message.id, message.images);
    },
    [submitMessage]
  );

  const handleRetryAssistant = useCallback(
    (assistantMessageId: string) => {
      if (sendingRef.current) return;
      const index = messages.findIndex(message => message.id === assistantMessageId);
      if (index < 0) return;
      const question = [...messages.slice(0, index)]
        .reverse()
        .find(message => message.role === 'user');
      if (!question) return;
      void submitMessage(question.content, question.id, question.images);
    },
    [messages, submitMessage]
  );

  const handlePickImages = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(event.target.files ?? []);
      event.target.value = '';
      if (files.length === 0) return;

      setImageError(null);
      const drafts = [...attachments];

      for (const file of files) {
        const problem = validateChatImageFile(file, drafts.length);
        if (problem) {
          setImageError(problem);
          break;
        }
        try {
          drafts.push(await createChatImageDraft(file));
        } catch (error) {
          setImageError(
            error instanceof ChatImageTooLargeError ? 'ai.imageTooLarge' : 'ai.imageUnsupported'
          );
          break;
        }
      }

      setAttachments(drafts);
    },
    [attachments]
  );

  const handleRemoveImage = useCallback((imageId: string) => {
    setAttachments(prev => prev.filter(image => image.id !== imageId));
    setImageError(null);
  }, []);

  const handleDeleteCurrentSession = useCallback(() => {
    if (!sessionToDelete || deleteSessionMutation.isPending) return;
    deleteSessionMutation.mutate(sessionToDelete.id);
  }, [deleteSessionMutation, sessionToDelete]);

  return (
    <div className="relative flex h-[100dvh] min-h-[100dvh] flex-col overflow-hidden bg-app font-sans text-text-primary">
      {isSubjectModalOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-app/80 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ai-subject-modal-title"
        >
          <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-border-color bg-surface-elevated shadow-2xl">
            <button
              type="button"
              onClick={() => setIsSubjectModalOpen(false)}
              aria-label={t('ai.closeSubjectAria')}
              className="absolute right-4 top-4 rounded-full p-2 text-text-secondary transition hover:bg-secondary"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="p-6 sm:p-8">
              <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                <Sparkles className="h-8 w-8" aria-hidden="true" />
              </div>

              <div className="mb-8 text-center">
                <h2 id="ai-subject-modal-title" className="text-2xl font-bold text-text-primary">
                  {t('ai.brand')}
                </h2>
                <p className="mt-2 text-sm leading-6 text-text-secondary">
                  {t('ai.selectSubjectHint')}
                </p>
              </div>

              {isSubjectsError ? (
                <div className="rounded-2xl border border-border-color bg-surface p-4">
                  <div className="flex gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-text-primary">
                        {t('ai.subjectsLoadError')}
                      </p>
                      <p className="mt-1 text-xs leading-5 text-text-secondary">
                        {t('ai.subjectsLoadErrorHint')}
                      </p>
                      <button
                        type="button"
                        onClick={() => void refetchSubjects()}
                        disabled={isSubjectsFetching}
                        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {isSubjectsFetching ? (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCcw className="h-4 w-4" aria-hidden="true" />
                        )}
                        {t('common.retry')}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <label htmlFor="ai-subject-select" className="mb-2 block text-sm font-semibold text-text-primary">
                    {t('ai.selectSubject')}
                  </label>

                  <div className="relative">
                    <select
                      id="ai-subject-select"
                      onChange={event => handleSubjectSelect(event.target.value)}
                      className="w-full cursor-pointer appearance-none rounded-2xl border border-input-border bg-input-bg px-5 py-4 pr-11 text-text-primary transition focus:outline-none focus:ring-2 focus:ring-focus-ring disabled:cursor-not-allowed disabled:opacity-50"
                      value={selectedSubject?.id || ''}
                      disabled={isSubjectsLoading}
                    >
                      <option value="" disabled>
                        {isSubjectsLoading ? t('ai.subjectsLoading') : t('ai.chooseSubjectPlaceholder')}
                      </option>

                      {subjects.map(subject => (
                        <option key={subject.id} value={subject.id}>
                          {pickLang(language, subject.name_bn, subject.name_en)}
                        </option>
                      ))}
                    </select>

                    <ChevronDown
                      className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-text-secondary"
                      aria-hidden="true"
                    />
                  </div>

                  {subjects.length === 0 && !isSubjectsLoading && (
                    <p className="mt-3 text-sm text-text-secondary">
                      {t('ai.noSubjects')}
                    </p>
                  )}
                </div>
              )}

              {selectedSubject && (
                <button
                  type="button"
                  onClick={() => setIsSubjectModalOpen(false)}
                  className="mt-6 w-full rounded-2xl border border-border-color bg-secondary px-4 py-3 text-sm font-semibold text-text-primary transition active:scale-[0.99]"
                >
                  {t('ai.continueWithPrevious')}
                </button>
              )}
            </div>

            <div className="flex items-start gap-2 border-t border-border-color bg-surface p-4">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              <p className="text-xs leading-5 text-text-secondary">
                {t('ai.subjectDisclaimer')}
              </p>
            </div>
          </div>
        </div>
      )}

      {isHistoryOpen && (
        <div className="fixed inset-0 z-[90]" role="dialog" aria-modal="true" aria-labelledby="ai-history-title">
          <button
            type="button"
            aria-label={t('ai.closeHistoryAria')}
            className="absolute inset-0 bg-app/75 backdrop-blur-sm"
            onClick={() => setIsHistoryOpen(false)}
          />

          <aside className="absolute bottom-0 left-0 top-0 flex w-[86%] max-w-sm flex-col border-r border-border-color bg-surface-elevated shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-color p-4">
              <div>
                <h2 id="ai-history-title" className="text-lg font-bold text-text-primary">
                  {t('ai.historyTitle')}
                </h2>
                <p className="text-xs text-text-secondary">
                  {t('ai.historySubtitle')}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsHistoryOpen(false)}
                aria-label={t('ai.closeHistoryAria')}
                className="rounded-2xl p-2 text-text-secondary transition hover:bg-secondary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="border-b border-border-color p-4">
              <button
                type="button"
                onClick={handleNewChat}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground transition active:scale-[0.99]"
              >
                <MessageCircle className="h-4 w-4" aria-hidden="true" />
                {t('ai.newChat')}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3">
              {isSessionsLoading ? (
                <div className="space-y-3 p-1">
                  {Array.from({ length: 5 }).map((_, index) => (
                    <div key={index} className="rounded-2xl border border-border-color bg-surface p-4">
                      <div className="h-3 w-3/4 animate-pulse rounded-full bg-secondary" />
                      <div className="mt-3 h-2 w-1/2 animate-pulse rounded-full bg-secondary" />
                    </div>
                  ))}
                </div>
              ) : isSessionsError ? (
                <div className="rounded-2xl border border-border-color bg-surface p-4">
                  <div className="flex gap-3">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-text-primary">
                        {t('ai.historyLoadError')}
                      </p>
                      <button
                        type="button"
                        onClick={() => void refetchSessions()}
                        disabled={isSessionsFetching}
                        className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary disabled:opacity-60"
                      >
                        {isSessionsFetching && (
                          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        )}
                        {t('common.retry')}
                      </button>
                    </div>
                  </div>
                </div>
              ) : chatSessions.length === 0 ? (
                <div className="flex min-h-56 flex-col items-center justify-center rounded-2xl border border-border-color bg-surface p-6 text-center">
                  <History className="mb-3 h-8 w-8 text-text-secondary" aria-hidden="true" />
                  <p className="text-sm font-semibold text-text-primary">
                    {t('ai.noChats')}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-text-secondary">
                    {t('ai.noChatsHint')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {chatSessions.map(session => {
                    const subjectName = session.subjectId
                      ? pickLang(language, subjectById.get(session.subjectId)?.name_bn ?? null, subjectById.get(session.subjectId)?.name_en ?? null)
                      : null;

                    const isActive = activeSessionId === session.id;

                    return (
                      <div
                        key={session.id}
                        className={`group rounded-2xl border p-3 transition ${
                          isActive
                            ? 'border-primary bg-primary/10'
                            : 'border-border-color bg-surface hover:bg-secondary'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenSession(session)}
                          className="w-full text-left"
                        >
                          <p className="line-clamp-2 text-sm font-semibold text-text-primary">
                            {session.title || t('ai.newChatTitle')}
                          </p>
                          <div className="mt-2 flex items-center justify-between gap-2 text-xs text-text-secondary">
                            <span className="truncate">
                              {subjectName || t('ai.noSubject')}
                            </span>
                            <span className="shrink-0">
                              {formatSessionDate(session.lastActiveAt, language)}
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSessionToDelete(session)}
                          className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-accent opacity-80 transition hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('ai.delete')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {sessionToDelete && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-app/80 p-4 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-session-title"
        >
          <div className="w-full max-w-sm rounded-3xl border border-border-color bg-surface-elevated p-6 shadow-2xl">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="delete-session-title" className="text-lg font-bold text-text-primary">
                  {t('ai.deleteConfirmTitle')}
                </h2>
                <p className="mt-2 text-sm leading-6 text-text-secondary">
                  {t('ai.deleteConfirmBody', { title: sessionToDelete.title || t('ai.newChatTitle') })}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                aria-label={t('ai.closeDeleteAria')}
                className="rounded-full p-2 text-text-secondary transition hover:bg-secondary"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {deleteSessionMutation.isError && (
              <div className="mb-4 rounded-2xl border border-border-color bg-surface p-3 text-sm text-accent">
                {t('ai.deleteError')}
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setSessionToDelete(null)}
                disabled={deleteSessionMutation.isPending}
                className="flex-1 rounded-2xl border border-border-color bg-secondary px-4 py-3 text-sm font-semibold text-text-primary transition active:scale-[0.99] disabled:opacity-60"
              >
                {t('common.cancel')}
              </button>

              <button
                type="button"
                onClick={handleDeleteCurrentSession}
                disabled={deleteSessionMutation.isPending}
                className="flex-1 rounded-2xl bg-accent px-4 py-3 text-sm font-semibold text-primary-foreground transition active:scale-[0.99] disabled:opacity-60"
              >
                {deleteSessionMutation.isPending ? t('ai.deleting') : t('ai.delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-20 shrink-0 border-b border-border-color bg-nav-bg/90 px-4 py-3 text-nav-text backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setIsHistoryOpen(true)}
              aria-label={t('ai.openHistoryAria')}
              className="rounded-2xl p-2.5 text-text-secondary transition hover:bg-secondary active:scale-95"
            >
              <History className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setIsSubjectModalOpen(true)}
              aria-label={t('ai.chooseSubjectAria')}
              className="min-w-0 rounded-2xl border border-border-color bg-secondary px-3 py-2 text-text-primary transition active:scale-[0.99]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate text-sm font-semibold">
                  {pickLang(language, selectedSubject?.name_bn ?? null, selectedSubject?.name_en ?? null) || t('ai.selectSubjectShort')}
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              </span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewChat}
              aria-label={t('ai.startNewChatAria')}
              className="rounded-2xl p-2.5 text-text-secondary transition hover:bg-secondary active:scale-95"
            >
              <MessageCircle className="h-5 w-5" aria-hidden="true" />
            </button>

            <div
              aria-label={t('ai.userAria')}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground"
            >
              {userInitial}
            </div>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-6 pt-6 sm:px-6">
        <div className="mx-auto max-w-4xl space-y-7">
          {isMessagesLoading && activeSessionId ? (
            <div className="space-y-5 pt-8">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex gap-4">
                  <div className="h-9 w-9 animate-pulse rounded-xl bg-surface" />
                  <div className="w-full max-w-md rounded-2xl border border-border-color bg-surface p-4">
                    <div className="h-2.5 w-3/4 animate-pulse rounded-full bg-secondary" />
                    <div className="mt-3 h-2.5 w-1/2 animate-pulse rounded-full bg-secondary" />
                  </div>
                </div>
              ))}
            </div>
          ) : isMessagesError && activeSessionId ? (
            <div className="flex min-h-[55dvh] items-center justify-center">
              <div className="max-w-sm rounded-3xl border border-border-color bg-surface p-6 text-center">
                <AlertCircle className="mx-auto mb-3 h-9 w-9 text-accent" aria-hidden="true" />
                <h1 className="text-lg font-bold text-text-primary">
                  {t('ai.messagesLoadError')}
                </h1>
                <p className="mt-2 text-sm leading-6 text-text-secondary">
                  {t('ai.messagesLoadErrorHint')}
                </p>
                <button
                  type="button"
                  onClick={() => void refetchMessages()}
                  disabled={isMessagesFetching}
                  className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60"
                >
                  {isMessagesFetching && (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  )}
                  {t('common.retry')}
                </button>
              </div>
            </div>
          ) : !hasMessages ? (
            <section className="flex min-h-[55dvh] flex-col items-center justify-center text-center">
              <div className="mb-6 flex h-20 w-20 rotate-3 items-center justify-center rounded-3xl bg-primary text-primary-foreground shadow-xl">
                <Sparkles className="h-10 w-10" aria-hidden="true" />
              </div>

              <h1 className="text-2xl font-bold text-text-primary sm:text-3xl">
                {t('ai.greeting')}
              </h1>

              <p className="mt-3 max-w-md text-sm leading-7 text-text-secondary">
                {selectedSubject
                  ? t('ai.welcomeWithSubject', { subject: pickLang(language, selectedSubject.name_bn, selectedSubject.name_en) })
                  : t('ai.welcomeNoSubject')}
              </p>

              {!selectedSubject && (
                <button
                  type="button"
                  onClick={() => setIsSubjectModalOpen(true)}
                  className="mt-6 rounded-2xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground transition active:scale-[0.99]"
                >
                  {t('ai.selectSubject')}
                </button>
              )}
            </section>
          ) : (
            messages.map(message => {
              const isUserMessage = message.role === 'user';
              const hasImages = Boolean(message.images && message.images.length > 0);
              const imageMarker = isUserMessage && isImageMarker(message.content);
              const showText = Boolean(message.content) && !(imageMarker && hasImages);
              const showMissingImage = imageMarker && !hasImages;

              return (
                <article
                  key={message.id}
                  className={`flex gap-3 sm:gap-5 ${isUserMessage ? 'flex-row-reverse' : ''}`}
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-sm ${
                      isUserMessage
                        ? 'bg-primary text-primary-foreground'
                        : 'border border-border-color bg-surface text-text-secondary'
                    }`}
                    aria-hidden="true"
                  >
                    {isUserMessage ? <User className="h-5 w-5" /> : <Bot className="h-5 w-5" />}
                  </div>

                  {isUserMessage ? (
                    <div className="flex max-w-[86%] min-w-0 flex-col items-end gap-2">
                      {hasImages && (
                        <div className="flex flex-wrap justify-end gap-2">
                          {message.images!.map((image, index) => (
                            <ChatImageThumb
                              key={`${message.id}-image-${index}`}
                              src={image.url}
                              alt={t('ai.imageAlt')}
                              onOpen={() => setPreviewImage(image.url)}
                            />
                          ))}
                        </div>
                      )}

                      {showText && (
                        <div className="rounded-2xl rounded-tr-none bg-primary px-4 py-2.5 text-[15px] leading-7 text-primary-foreground shadow-sm">
                          <p className="whitespace-pre-wrap break-words">{message.content}</p>
                        </div>
                      )}

                      {showMissingImage && (
                        <div className="flex items-center gap-2 rounded-2xl border border-border-color bg-surface px-3 py-2.5 text-xs text-text-secondary">
                          <ImageOff className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{t('ai.imageUnavailable')}</span>
                        </div>
                      )}

                      <div className="flex items-center gap-2 text-[11px] text-text-secondary">
                        <span>{formatTime(message.createdAt, language)}</span>
                      </div>

                      {message.status === 'failed' && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-end gap-2 text-xs leading-5 text-accent"
                        >
                          <span>{message.error || t('ai.sendFailed')}</span>
                          <button
                            type="button"
                            onClick={() => handleRetryMessage(message)}
                            disabled={isGenerating}
                            className="font-semibold underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {t('ai.resend')}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="min-w-0 flex-1">
                      {message.content ? (
                        <MarkdownReply content={message.content} />
                      ) : message.streaming ? (
                        <ThinkingIndicator label={t('ai.generatingAria')} />
                      ) : null}
                      {message.streaming && message.content && (
                        <span className="sr-only">{t('ai.generatingAria')}</span>
                      )}
                      {message.status === 'failed' && (
                        <div
                          role="alert"
                          className="mt-2 flex flex-wrap items-center gap-2 text-xs leading-5 text-accent"
                        >
                          <span>{message.error || t('ai.errorGeneric')}</span>
                          <button
                            type="button"
                            onClick={() => handleRetryAssistant(message.id)}
                            disabled={isGenerating}
                            className="font-semibold underline underline-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {t('ai.resend')}
                          </button>
                        </div>
                      )}
                      {!(message.streaming && !message.content) && (
                        <div className="mt-1.5 text-[11px] text-text-secondary">
                          {formatTime(message.createdAt, language)}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}

          <div ref={scrollRef} className="h-1" />
        </div>
      </main>

      <footer className="shrink-0 bg-app/90 px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-2.5 backdrop-blur-md sm:px-6 sm:pb-4">
        <div className="mx-auto max-w-4xl">
          <form
            onSubmit={handleSendMessage}
            className="rounded-[1.75rem] border border-border-color bg-surface-elevated px-3 py-2.5 shadow-lg transition focus-within:ring-2 focus-within:ring-focus-ring"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={CHAT_IMAGE_ACCEPT}
              multiple
              onChange={handlePickImages}
              className="hidden"
            />

            {attachments.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-2 px-1 pt-1">
                {attachments.map(image => (
                  <div key={image.id} className="relative">
                    <img
                      src={image.dataUrl}
                      alt={t('ai.imageAlt')}
                      className="max-h-20 max-w-[120px] rounded-xl border border-border-color bg-surface object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemoveImage(image.id)}
                      aria-label={t('ai.removeImage')}
                      className="absolute -right-1.5 -top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition active:scale-95"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {imageError && (
              <p role="alert" className="mb-2 px-1 text-[11px] text-accent">
                {t(imageError)}
              </p>
            )}

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isGenerating}
                aria-label={t('ai.attachImage')}
                title={t('ai.attachImage')}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border-color bg-secondary text-text-primary transition hover:bg-app active:scale-95 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ImagePlus className="h-5 w-5" aria-hidden="true" />
              </button>

              <textarea
                ref={textareaRef}
                value={input}
                onChange={event => setInput(event.target.value.slice(0, MAX_MESSAGE_LENGTH))}
                onInput={resizeTextarea}
                rows={1}
                placeholder={
                  selectedSubject
                    ? t('ai.inputPlaceholderSubject', { subject: pickLang(language, selectedSubject.name_bn, selectedSubject.name_en) })
                    : t('ai.inputPlaceholder')
                }
                className="max-h-[144px] min-h-[44px] min-w-0 flex-1 resize-none overflow-x-hidden overflow-y-hidden border-none bg-transparent py-2.5 text-[15px] leading-6 text-text-primary placeholder:text-text-secondary focus:outline-none"
                autoComplete="off"
                aria-label={t('ai.inputAria')}
              />

              {isGenerating ? (
                <button
                  type="button"
                  onClick={handleStop}
                  aria-label={t('ai.stopAria')}
                  title={t('ai.stopAria')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground transition active:scale-95"
                >
                  <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!canSendMessage}
                  aria-label={t('ai.sendAria')}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition active:scale-95 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-text-secondary"
                >
                  <Send className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </form>

          <div className="mt-2 flex items-center justify-between gap-3 px-1">
            <p className="text-[10px] leading-4 text-text-secondary">
              {t('ai.aiDisclaimer')}
            </p>

            <span
              className={`shrink-0 text-[10px] ${
                remainingCharacters < 80 ? 'text-accent' : 'text-text-secondary'
              }`}
            >
              {remainingCharacters}
            </span>
          </div>
        </div>
      </footer>

      {previewImage && (
        <div
          className="fixed inset-0 z-[150] flex items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('ai.imageAlt')}
        >
          <button
            type="button"
            aria-label={t('ai.closeImageAria')}
            onClick={() => setPreviewImage(null)}
            className="absolute inset-0 h-full w-full cursor-zoom-out"
          />
          <img
            src={previewImage}
            alt={t('ai.imageAlt')}
            onError={() => setPreviewImage(null)}
            className="relative z-10 max-h-[90dvh] max-w-full rounded-xl object-contain"
          />
          <button
            type="button"
            onClick={() => setPreviewImage(null)}
            aria-label={t('ai.closeImageAria')}
            className="absolute right-4 top-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur transition active:scale-95"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

export default AIChatPage;
