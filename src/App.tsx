import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, type User } from 'firebase/auth';
import { ArrowLeft, Download, Film, Menu, Moon, Sparkles, Sun } from 'lucide-react';
import {
  auth,
  createConversationRecord,
  DEFAULT_PREFERENCES,
  deleteConversationRecord,
  ensureUserProfile,
  logoutUser,
  makeSafeId,
  saveArtifactRecord,
  saveMessageRecord,
  saveUserPreferences,
  subscribeArtifacts,
  subscribeConversations,
  subscribeMessages,
  subscribePlans,
  updateConversationRecord,
} from './lib/firebase';
import {
  detectDirectFileIntent,
  generateApprovedPresentation,
  generateDirectFile,
  markdownToPresentationSpec,
  parsePresentationOptions,
} from './lib/exportHelper';
import { DEEPARENA_APP_URL } from './lib/pptCodeBuilder';
import { SLIDESPEAK_APP_URL } from './lib/slidespeak';
import { LANGUAGES, t } from './i18n/translations';
import { Sidebar } from './components/Sidebar';
import { ChatWorkspace, type ChatOutputTarget } from './components/ChatWorkspace';
import { AuthModal } from './components/AuthModal';
import { SettingsModal } from './components/SettingsModal';
import { VoiceAssistantModal } from './components/VoiceAssistantModal';
import { BirthdayOverlay } from './components/BirthdayOverlay';
import { AppShellSkeleton, WorkspaceSkeleton } from './components/WorkspaceSkeleton';
import type {
  ChatAttachment,
  ChatMessage,
  Citation,
  Conversation,
  DocumentSpec,
  ExecutionPlan,
  GeneratedArtifact,
  GeneratedChatFile,
  LanguageCode,
  PptWorkflowProvider,
  PresentationSpec,
  ThemeMode,
  ThinkingDepth,
  UserPreferences,
  UserProfile,
  WorkspaceMode,
} from './types/luna';

const PlanningWorkspace = lazy(() =>
  import('./components/PlanningWorkspace').then((m) => ({ default: m.PlanningWorkspace })),
);
const ResearchWorkspace = lazy(() =>
  import('./components/ResearchWorkspace').then((m) => ({ default: m.ResearchWorkspace })),
);
const HumanizerWorkspace = lazy(() =>
  import('./components/HumanizerWorkspace').then((m) => ({ default: m.HumanizerWorkspace })),
);
const DocumentStudio = lazy(() =>
  import('./components/DocumentStudio').then((m) => ({ default: m.DocumentStudio })),
);
const PresentationStudio = lazy(() =>
  import('./components/PresentationStudio').then((m) => ({ default: m.PresentationStudio })),
);
const FileAnalysisWorkspace = lazy(() =>
  import('./components/FileAnalysisWorkspace').then((m) => ({ default: m.FileAnalysisWorkspace })),
);
const PromoStudio = lazy(() =>
  import('./components/PromoStudio').then((m) => ({ default: m.PromoStudio })),
);
const PythonCompilerWorkspace = lazy(() =>
  import('./components/PythonCompilerWorkspace').then((m) => ({ default: m.PythonCompilerWorkspace })),
);
const ArenaWorkspace = lazy(() =>
  import('./components/ArenaWorkspace').then((m) => ({ default: m.ArenaWorkspace })),
);
const ModelDirectoryWorkspace = lazy(() =>
  import('./components/ModelDirectoryWorkspace').then((m) => ({ default: m.ModelDirectoryWorkspace })),
);
const ImageStudioWorkspace = lazy(() =>
  import('./components/ImageStudioWorkspace').then((m) => ({ default: m.ImageStudioWorkspace })),
);
const DataAnalysisWorkspace = lazy(() =>
  import('./components/DataAnalysisWorkspace').then((m) => ({ default: m.DataAnalysisWorkspace })),
);
const ApiDashboardWorkspace = lazy(() =>
  import('./components/ApiDashboardWorkspace').then((m) => ({ default: m.ApiDashboardWorkspace })),
);
const ScienceQuizWorkspace = lazy(() =>
  import('./components/ScienceQuizWorkspace').then((m) => ({ default: m.ScienceQuizWorkspace })),
);
const QuranWorkspace = lazy(() =>
  import('./components/QuranWorkspace').then((m) => ({ default: m.QuranWorkspace })),
);

const GUEST_CONVS_STORAGE_KEY = 'luna_guest_conversations_v1';
const GUEST_MSGS_STORAGE_KEY = 'luna_guest_messages_v1';

function loadStoredGuestConversations(): Conversation[] {
  try {
    const raw = localStorage.getItem(GUEST_CONVS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Conversation[]) : [];
  } catch {
    return [];
  }
}

function loadStoredGuestMessages(): Record<string, ChatMessage[]> {
  try {
    const raw = localStorage.getItem(GUEST_MSGS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, ChatMessage[]>)
      : {};
  } catch {
    return {};
  }
}

function isGreetingOnlyText(text: string): boolean {
  const normalized = text
    .toLowerCase()
    .replace(/[!?.،,؟\s]+/g, ' ')
    .trim();
  return /^(hi|hello|hey|yo|hola|bonjour|salut|good morning|good evening|how are you|مرحبا|أهلا|اهلا|السلام عليكم|هاي|هلا)$/.test(
    normalized,
  );
}

function cleanGeneratedTitle(raw: string, fallback: string): string {
  const cleaned = raw
    .split('\n')[0]
    .replace(/^(title|subject|topic)\s*:\s*/i, '')
    .replace(/^["'`«»#*•\-\s]+|["'`«»#*.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 72);
  return cleaned.length >= 2 ? cleaned : fallback;
}

function buildInitialThemeTitle(text: string, attachments: ChatAttachment[]): string {
  const raw = (text || '').replace(/\s+/g, ' ').trim();
  const stripped = raw
    .replace(
      /^(hi|hello|hey|luna|please|can you|could you|help me|i want to|i need to|مرحبا|أهلا|اهلا|السلام عليكم|ممكن|من فضلك)\s+[,،:!\-]?\s*/i,
      '',
    )
    .trim();
  const candidate = stripped.length >= 4 ? stripped : raw;
  if (candidate) {
    if (candidate.length <= 56) return candidate;
    const cut = candidate.slice(0, 56);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > 24 ? cut.slice(0, lastSpace) : cut).trim();
  }
  if (attachments[0]?.name) {
    return attachments[0].name.slice(0, 56);
  }
  return 'New Conversation';
}

const SUPPORTED_LANG_CODES = new Set<string>(LANGUAGES.map((l) => l.code));

function getLanguageFromUrl(): LanguageCode | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const qLang = params.get('lang')?.trim().toLowerCase();
    if (qLang && SUPPORTED_LANG_CODES.has(qLang)) {
      return qLang as LanguageCode;
    }
    const pathMatch = window.location.pathname.match(/^\/([a-z]{2})\/?$/i);
    if (pathMatch) {
      const pLang = pathMatch[1].toLowerCase();
      if (SUPPORTED_LANG_CODES.has(pLang)) {
        return pLang as LanguageCode;
      }
    }
  } catch {
    // ignore URL parsing errors
  }
  return null;
}

export default function App() {
  const urlLangRef = useRef<LanguageCode | null>(getLanguageFromUrl());
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    const savedTheme = (localStorage.getItem('luna_theme') as ThemeMode) || 'dark';
    const rawSaved = localStorage.getItem('luna_language');
    const savedLang: LanguageCode =
      rawSaved && SUPPORTED_LANG_CODES.has(rawSaved) ? (rawSaved as LanguageCode) : 'en';
    const initialLang = urlLangRef.current || savedLang;
    if (urlLangRef.current) {
      localStorage.setItem('luna_language', initialLang);
    }
    return { ...DEFAULT_PREFERENCES, theme: savedTheme, language: initialLang };
  });

  const [selectedModel, setSelectedModel] = useState<string>(
    () => preferences.defaultModel || 'openai/gpt-oss-20b',
  );
  const [mode, setMode] = useState<WorkspaceMode>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  // Cloud + guest conversation state
  const [cloudConversations, setCloudConversations] = useState<Conversation[]>([]);
  const [guestConversations, setGuestConversations] = useState<Conversation[]>(
    loadStoredGuestConversations,
  );
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [cloudMessages, setCloudMessages] = useState<ChatMessage[]>([]);
  const [guestMessagesMap, setGuestMessagesMap] = useState<Record<string, ChatMessage[]>>(
    loadStoredGuestMessages,
  );
  const [streamingDraft, setStreamingDraft] = useState<{
    conversationId: string;
    message: ChatMessage;
  } | null>(null);

  const [plans, setPlans] = useState<ExecutionPlan[]>([]);
  const [artifacts, setArtifacts] = useState<GeneratedArtifact[]>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const manuallyRenamedIdsRef = useRef<Set<string>>(new Set());
  const autoTitledIdsRef = useRef<Set<string>>(new Set());
  const [studioDocHandoff, setStudioDocHandoff] = useState<{
    format: 'pdf' | 'docx';
    spec: DocumentSpec;
    key: number;
  } | null>(null);
  const [studioDeckHandoff, setStudioDeckHandoff] = useState<{
    spec: PresentationSpec;
    key: number;
    id?: string;
  } | null>(null);

  const isVerifiedCloud = Boolean(firebaseUser && firebaseUser.emailVerified);

  // Apply theme to <html>
  useEffect(() => {
    localStorage.setItem('luna_theme', preferences.theme);
    const apply = () => {
      const dark =
        preferences.theme === 'dark' ||
        (preferences.theme === 'system' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    if (preferences.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [preferences.theme]);

  // Apply language & RTL direction to <html>
  useEffect(() => {
    localStorage.setItem('luna_language', preferences.language);
    document.documentElement.lang = preferences.language;
    document.documentElement.dir = preferences.language === 'ar' ? 'rtl' : 'ltr';
  }, [preferences.language]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        try {
          const profile = await ensureUserProfile(user);
          setUserProfile(profile);
          if (profile.preferences) {
            const urlLang = urlLangRef.current;
            setPreferences(
              urlLang ? { ...profile.preferences, language: urlLang } : profile.preferences,
            );
            if (profile.preferences.defaultModel) {
              setSelectedModel(profile.preferences.defaultModel);
            }
          }
        } catch {
          setUserProfile({
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || 'User',
            role: 'user',
            preferences,
          });
        }
      } else {
        setUserProfile(null);
        setCloudConversations([]);
        setCloudMessages([]);
        setPlans([]);
        setArtifacts([]);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Firestore real-time listeners when authenticated & verified
  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    const uid = firebaseUser.uid;
    const unsubConvs = subscribeConversations(uid, setCloudConversations);
    const unsubPlans = subscribePlans(uid, setPlans);
    const unsubArtifacts = subscribeArtifacts(uid, setArtifacts);
    return () => {
      unsubConvs();
      unsubPlans();
      unsubArtifacts();
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  // Persist guest conversations and messages so users can reopen any chat after refresh
  useEffect(() => {
    try {
      const trimmedConvs = guestConversations.slice(0, 40);
      localStorage.setItem(GUEST_CONVS_STORAGE_KEY, JSON.stringify(trimmedConvs));
      const allowedIds = new Set(trimmedConvs.map((c) => c.id));
      const trimmedMsgs: Record<string, ChatMessage[]> = {};
      for (const [cid, msgs] of Object.entries(guestMessagesMap)) {
        if (allowedIds.has(cid)) {
          trimmedMsgs[cid] = msgs.slice(-100);
        }
      }
      localStorage.setItem(GUEST_MSGS_STORAGE_KEY, JSON.stringify(trimmedMsgs));
    } catch {
      // Ignore storage quota errors
    }
  }, [guestConversations, guestMessagesMap]);

  useEffect(() => {
    if (!activeConversationId || !firebaseUser || !firebaseUser.emailVerified) {
      setCloudMessages([]);
      return;
    }
    setCloudMessages([]);
    const unsub = subscribeMessages(activeConversationId, firebaseUser.uid, setCloudMessages);
    return () => unsub();
  }, [activeConversationId, firebaseUser?.uid, firebaseUser?.emailVerified]);

  const conversations = isVerifiedCloud ? cloudConversations : guestConversations;
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeConversationId) || null,
    [conversations, activeConversationId],
  );
  const activeMessages = useMemo(() => {
    if (!activeConversationId) return [];
    const persisted = isVerifiedCloud
      ? cloudMessages
      : guestMessagesMap[activeConversationId] || [];
    if (
      streamingDraft &&
      streamingDraft.conversationId === activeConversationId &&
      !persisted.some((m) => m.id === streamingDraft.message.id)
    ) {
      return [...persisted, streamingDraft.message];
    }
    return persisted;
  }, [activeConversationId, isVerifiedCloud, cloudMessages, guestMessagesMap, streamingDraft]);

  const labels = t(preferences.language);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [exportMenuOpen]);

  const cycleTheme = () => {
    const isDarkNow = document.documentElement.classList.contains('dark');
    const nextTheme: ThemeMode = isDarkNow ? 'light' : 'dark';
    const nextPrefs = { ...preferences, theme: nextTheme };
    setPreferences(nextPrefs);
    if (firebaseUser && firebaseUser.emailVerified) {
      saveUserPreferences(firebaseUser.uid, nextPrefs).catch(() => {});
    }
  };

  const handleModelChange = (modelId: string) => {
    setSelectedModel(modelId);
    const nextPrefs = { ...preferences, defaultModel: modelId };
    setPreferences(nextPrefs);
    if (firebaseUser && firebaseUser.emailVerified) {
      saveUserPreferences(firebaseUser.uid, nextPrefs).catch(() => {});
    }
  };

  const applyConversationTitle = async (convId: string, nextTitle: string) => {
    const clean = nextTitle.trim().slice(0, 120);
    if (!clean || manuallyRenamedIdsRef.current.has(convId)) return;
    if (!isVerifiedCloud) {
      setGuestConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: clean } : c)),
      );
    } else {
      setCloudConversations((prev) =>
        prev.map((c) => (c.id === convId ? { ...c, title: clean } : c)),
      );
      await updateConversationRecord(convId, { title: clean }).catch(() => {});
    }
  };

  const maybeGenerateThematicTitle = async (convId: string, msgs: ChatMessage[]) => {
    if (manuallyRenamedIdsRef.current.has(convId)) return;
    const firstUserMsg = msgs.find((m) => m.role === 'user')?.content || '';
    const shouldRefineAfterGreeting =
      msgs.length >= 3 && msgs.length <= 4 && isGreetingOnlyText(firstUserMsg);
    if (autoTitledIdsRef.current.has(convId) && !shouldRefineAfterGreeting) return;

    const usable = msgs
      .filter((m) => m.content && !m.content.startsWith('Error: ') && m.content !== 'Stopped.')
      .slice(0, 4);
    if (usable.length < 2) return;

    autoTitledIdsRef.current.add(convId);
    const transcript = usable
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 500)}`)
      .join('\n\n');

    try {
      const res = await fetch('/api/gemini/utility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: 'chat_title', content: transcript }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { result?: string };
      if (!data.result?.trim()) return;
      const fallback = buildInitialThemeTitle(firstUserMsg, []);
      const themedTitle = cleanGeneratedTitle(data.result, fallback);
      await applyConversationTitle(convId, themedTitle);
    } catch {
      // Keep fallback title quietly if titling fails
    }
  };

  const runChatCompletion = async (
    convId: string,
    history: ChatMessage[],
    attachments: ChatAttachment[],
    model: string,
    thinkingLevel: ThinkingDepth,
    useSearch: boolean,
    pendingPersistence?: Promise<unknown>,
  ) => {
    setIsStreaming(true);
    const controller = new AbortController();
    abortRef.current = controller;

    const assistantMsgId = makeSafeId('msg');
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      conversationId: convId,
      role: 'assistant',
      content: '',
      model,
      createdAt: Date.now(),
    };

    setStreamingDraft({ conversationId: convId, message: placeholderAssistant });

    let accumulatedText = '';
    let finalModel = model;
    let finalRequestedModel = model;
    let finalFallbackReason: string | undefined;
    let finalCitations: Citation[] = [];
    let rafId: number | null = null;

    const flushStreamingDraft = () => {
      rafId = null;
      setStreamingDraft((prev) =>
        prev && prev.conversationId === convId && prev.message.id === assistantMsgId
          ? { ...prev, message: { ...prev.message, content: accumulatedText } }
          : prev,
      );
    };

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: history.map((m) => ({ role: m.role, content: m.content })),
          attachments,
          model,
          thinkingLevel,
          useSearch,
          language: 'auto',
          responseStyle: preferences.responseStyle,
        }),
      });

      if (!res.ok) {
        const rawErr = await res.text().catch(() => '');
        let parsedErr = '';
        try {
          parsedErr = ((JSON.parse(rawErr) as { error?: string }).error || '').trim();
        } catch {
          parsedErr = '';
        }
        throw new Error(
          parsedErr ||
            `HTTP ${res.status} (${res.statusText || 'Server error'}) — verify the API backend is active.`,
        );
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('Streaming unavailable.');
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let payload: {
            type?: string;
            text?: string;
            model?: string;
            requestedModel?: string;
            fallbackReason?: string;
            citations?: Citation[];
            error?: string;
          };
          try {
            payload = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (payload.type === 'meta' && payload.model) {
            finalModel = payload.model;
            if (payload.requestedModel) finalRequestedModel = payload.requestedModel;
            if (payload.fallbackReason) finalFallbackReason = payload.fallbackReason;
            setStreamingDraft((prev) =>
              prev && prev.message.id === assistantMsgId
                ? {
                    ...prev,
                    message: {
                      ...prev.message,
                      model: finalModel,
                      requestedModel: finalRequestedModel,
                      fallbackReason: finalFallbackReason,
                    },
                  }
                : prev,
            );
          } else if (payload.type === 'chunk') {
            accumulatedText += payload.text || '';
            if (rafId === null) {
              rafId = window.requestAnimationFrame(flushStreamingDraft);
            }
          } else if (payload.type === 'done') {
            finalModel = payload.model || finalModel || model;
            if (payload.requestedModel) finalRequestedModel = payload.requestedModel;
            if (payload.fallbackReason) finalFallbackReason = payload.fallbackReason;
            finalCitations = payload.citations || [];
          } else if (payload.type === 'error') {
            throw new Error(payload.error || 'AI error.');
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        accumulatedText =
          accumulatedText ||
          `Error: ${err instanceof Error ? err.message : 'Unable to generate response.'}`;
      }
    } finally {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      setIsStreaming(false);
      abortRef.current = null;
    }

    const finalAssistantMsg: ChatMessage = {
      ...placeholderAssistant,
      content: accumulatedText || 'Stopped.',
      model: finalModel,
      requestedModel: finalRequestedModel,
      ...(finalFallbackReason ? { fallbackReason: finalFallbackReason } : {}),
      citations: finalCitations,
    };

    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] || []), finalAssistantMsg],
      }));
      setGuestConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messageCount: history.length + 1,
                lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
                updatedAt: Date.now(),
              }
            : c,
        ),
      );
      setStreamingDraft((prev) => (prev?.message.id === assistantMsgId ? null : prev));
    } else if (firebaseUser) {
      setCloudMessages((prev) =>
        prev.some((m) => m.id === assistantMsgId) ? prev : [...prev, finalAssistantMsg],
      );
      setStreamingDraft((prev) => (prev?.message.id === assistantMsgId ? null : prev));
      if (pendingPersistence) {
        await pendingPersistence.catch(() => {});
      }
      await saveMessageRecord(finalAssistantMsg, firebaseUser.uid).catch(() => {});
      await updateConversationRecord(convId, {
        messageCount: history.length + 1,
        lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
      }).catch(() => {});
    } else {
      setStreamingDraft((prev) => (prev?.message.id === assistantMsgId ? null : prev));
    }

    if (
      finalAssistantMsg.content &&
      !finalAssistantMsg.content.startsWith('Error: ') &&
      finalAssistantMsg.content !== 'Stopped.'
    ) {
      void maybeGenerateThematicTitle(convId, [...history, finalAssistantMsg]);
    }
  };

  const runDirectFileGeneration = async (
    convId: string,
    history: ChatMessage[],
    promptText: string,
    attachments: ChatAttachment[],
    format: 'pdf' | 'docx' | 'pptx',
    model: string,
    pendingPersistence?: Promise<unknown>,
  ) => {
    setIsStreaming(true);
    const assistantMsgId = makeSafeId('msg');
    const formatLabel = format === 'docx' ? 'Word (.docx)' : format === 'pptx' ? 'PowerPoint (.pptx)' : 'PDF';
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      conversationId: convId,
      role: 'assistant',
      content:
        format === 'pptx'
          ? 'Building your editable **PowerPoint (.pptx)** deck with visuals, charts, and speaker notes...'
          : `Searching live sources and generating your **${formatLabel}** file directly...`,
      model,
      createdAt: Date.now(),
    };

    setStreamingDraft({ conversationId: convId, message: placeholderAssistant });

    let generatedFile: GeneratedChatFile | undefined;
    let finalText = '';

    try {
      const contextText = attachments
        .map((a) => a.textContent)
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 12000);

      generatedFile = await generateDirectFile({
        prompt: promptText,
        format,
        language: 'auto',
        contextText: contextText || undefined,
        useWebSearch: true,
        autoDownload: true,
      });

      const sourceNote =
        format !== 'pdf' && generatedFile.sources && generatedFile.sources.length > 0
          ? ` Researched across ${generatedFile.sources.length} live web sources (embedded in the file).`
          : '';

      finalText = generatedFile.googleSlidesUrl
        ? `Created your presentation in **Google Slides** and exported **${generatedFile.filename}**.${sourceNote}\n\n${generatedFile.summary}`
        : format === 'pptx' && generatedFile.presentationId
          ? `Created editable presentation **${generatedFile.filename}** (ID: \`${generatedFile.presentationId}\`) and started the download.\n\n${generatedFile.summary} — open it in **Presentation Studio** anytime to apply AI edits and re-export.`
          : `Generated **${generatedFile.filename}** (${formatLabel}) and started the download.${sourceNote}\n\n${generatedFile.summary}`;

      if (isVerifiedCloud && firebaseUser) {
        await saveArtifactRecord(
          {
            id: makeSafeId(format === 'pptx' ? 'deck' : 'doc'),
            type: format,
            title: generatedFile.title,
            summary: generatedFile.summary.slice(0, 400),
            metadata:
              format === 'pptx'
                ? {
                    presentation: generatedFile.presentationSpec,
                    ...(generatedFile.presentationId ? { presentationId: generatedFile.presentationId } : {}),
                  }
                : { document: generatedFile.documentSpec },
          },
          firebaseUser.uid,
        ).catch(() => {});
      }
    } catch (err) {
      finalText = `Error: ${err instanceof Error ? err.message : `Unable to generate ${formatLabel}.`}`;
    } finally {
      setIsStreaming(false);
    }

    const finalAssistantMsg: ChatMessage = {
      ...placeholderAssistant,
      model: generatedFile?.modelUsed || model,
      content: finalText,
      citations: format === 'pdf' ? [] : generatedFile?.sources,
      generatedFile,
    };

    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] || []), finalAssistantMsg],
      }));
      setGuestConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messageCount: history.length + 1,
                lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
                updatedAt: Date.now(),
              }
            : c,
        ),
      );
      setStreamingDraft((prev) => (prev?.message.id === assistantMsgId ? null : prev));
    } else if (firebaseUser) {
      setCloudMessages((prev) =>
        prev.some((m) => m.id === assistantMsgId) ? prev : [...prev, finalAssistantMsg],
      );
      setStreamingDraft((prev) => (prev?.message.id === assistantMsgId ? null : prev));
      if (pendingPersistence) {
        await pendingPersistence.catch(() => {});
      }
      await saveMessageRecord(finalAssistantMsg, firebaseUser.uid).catch(() => {});
      await updateConversationRecord(convId, {
        messageCount: history.length + 1,
        lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
      }).catch(() => {});
    } else {
      setStreamingDraft((prev) => (prev?.message.id === assistantMsgId ? null : prev));
    }

    if (generatedFile?.title && !autoTitledIdsRef.current.has(convId)) {
      autoTitledIdsRef.current.add(convId);
      void applyConversationTitle(convId, cleanGeneratedTitle(generatedFile.title, generatedFile.title));
    } else if (!finalText.startsWith('Error: ')) {
      void maybeGenerateThematicTitle(convId, [...history, finalAssistantMsg]);
    }
  };

  const updateChatMessageById = (
    convId: string,
    msgId: string,
    updater: (msg: ChatMessage) => ChatMessage,
    persistCloud = false,
  ) => {
    let updatedMessage: ChatMessage | null = null;
    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: (prev[convId] || []).map((m) => {
          if (m.id !== msgId) return m;
          updatedMessage = updater(m);
          return updatedMessage;
        }),
      }));
    } else {
      setCloudMessages((prev) =>
        prev.map((m) => {
          if (m.id !== msgId) return m;
          updatedMessage = updater(m);
          return updatedMessage;
        }),
      );
      if (persistCloud && firebaseUser && updatedMessage) {
        void saveMessageRecord(updatedMessage, firebaseUser.uid).catch(() => {});
      }
    }
  };

  const handlePptUpdateScriptDraft = (messageId: string, scriptText: string) => {
    if (!activeConversationId) return;
    updateChatMessageById(
      activeConversationId,
      messageId,
      (m) =>
        m.pptWorkflow ? { ...m, pptWorkflow: { ...m.pptWorkflow, scriptText } } : m,
      false,
    );
  };

  const handlePptChooseProvider = async (
    messageId: string,
    provider: PptWorkflowProvider,
    explicitConvId?: string,
    explicitMessage?: ChatMessage,
  ) => {
    const convId = explicitConvId || activeConversationId;
    if (!convId) return;
    const targetMsg =
      explicitMessage || activeMessages.find((m) => m.id === messageId);
    const wf = targetMsg?.pptWorkflow;
    if (!wf) return;

    const providerLabel = provider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';
    updateChatMessageById(
      convId,
      messageId,
      (m) => ({
        ...m,
        content: `Preparing a plain-language slide script for **${providerLabel}**...`,
        pptWorkflow: {
          ...(m.pptWorkflow || wf),
          provider,
          stage: 'generating-script',
          error: undefined,
          statusNote: undefined,
        },
      }),
      false,
    );

    try {
      const res = await fetch('/api/presentations/script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: wf.topic,
          provider,
          slideCount: wf.slideCount,
          theme: wf.theme,
          language: 'auto',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        scriptText?: string;
        presentation?: PresentationSpec;
        slideSpeakConfigured?: boolean;
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok || !data.scriptText || !data.presentation) {
        throw new Error(data.error || 'Could not generate presentation script.');
      }

      const slideTotal = data.presentation.slides?.length || wf.slideCount;
      updateChatMessageById(
        convId,
        messageId,
        (m) => ({
          ...m,
          model: data.modelUsed || m.model,
          content: `I prepared a **${slideTotal}-slide script** for **${providerLabel}** about **${wf.topic}**.\n\nReview or edit it below. When you're happy with it, click **Approve & Build PPTX** (or reply \`approve\`) and I'll build and export your downloadable **.PPTX**.`,
          pptWorkflow: {
            ...(m.pptWorkflow || wf),
            provider,
            stage: 'awaiting-approval',
            scriptText: data.scriptText,
            presentationSpec: data.presentation,
            slideSpeakConfigured: Boolean(data.slideSpeakConfigured),
            error: undefined,
          },
        }),
        true,
      );
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Unable to generate presentation script.';
      updateChatMessageById(
        convId,
        messageId,
        (m) => ({
          ...m,
          content: `Could not draft the **${providerLabel}** script: ${errMsg}`,
          pptWorkflow: {
            ...(m.pptWorkflow || wf),
            provider,
            stage: 'error',
            error: errMsg,
          },
        }),
        false,
      );
    }
  };

  const handlePptApproveScript = async (
    messageId: string,
    editedScript: string,
    explicitConvId?: string,
    explicitMessage?: ChatMessage,
  ) => {
    const convId = explicitConvId || activeConversationId;
    if (!convId) return;
    const targetMsg =
      explicitMessage || activeMessages.find((m) => m.id === messageId);
    const wf = targetMsg?.pptWorkflow;
    if (!wf) return;

    const provider: PptWorkflowProvider = wf.provider || 'deeparena';
    const providerLabel = provider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';
    const trimmedEdited = editedScript.trim();
    const trimmedOriginal = (wf.scriptText || '').trim();

    let finalSpec: PresentationSpec;
    if (wf.presentationSpec && trimmedEdited === trimmedOriginal) {
      finalSpec = wf.presentationSpec;
    } else if (trimmedEdited) {
      const reparsed = markdownToPresentationSpec(
        wf.presentationSpec?.title || wf.topic,
        trimmedEdited,
        preferences.language,
      );
      finalSpec = {
        ...reparsed,
        theme: wf.presentationSpec?.theme || wf.theme,
        title: wf.presentationSpec?.title || reparsed.title || wf.topic,
      };
    } else if (wf.presentationSpec) {
      finalSpec = wf.presentationSpec;
    } else {
      return;
    }

    updateChatMessageById(
      convId,
      messageId,
      (m) => ({
        ...m,
        content: `Script approved! Building your **${providerLabel}** presentation and exporting the downloadable **.PPTX**...`,
        pptWorkflow: {
          ...(m.pptWorkflow || wf),
          provider,
          stage: 'building',
          scriptText: editedScript,
          presentationSpec: finalSpec,
          error: undefined,
          statusNote:
            provider === 'slidespeak' && wf.slideSpeakConfigured
              ? 'Sending approved script to SlideSpeak and preparing your .PPTX...'
              : `Building your approved script into an editable ${providerLabel} .PPTX with visuals, charts, and speaker notes...`,
        },
      }),
      false,
    );

    try {
      let generatedFile: GeneratedChatFile;
      let externalUrl =
        provider === 'slidespeak' ? SLIDESPEAK_APP_URL : DEEPARENA_APP_URL;
      let statusNote = '';
      let finalContent = '';

      if (provider === 'slidespeak' && wf.slideSpeakConfigured) {
        const startRes = await fetch('/api/slidespeak/transform', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ presentation: finalSpec, fetchImages: true }),
        });
        const startData = (await startRes.json().catch(() => ({}))) as {
          taskId?: string;
          error?: string;
        };
        if (!startRes.ok || !startData.taskId) {
          throw new Error(startData.error || 'Failed to start SlideSpeak generation.');
        }

        let requestId = '';
        for (let attempt = 0; attempt < 45; attempt++) {
          await new Promise((r) => window.setTimeout(r, 2000));
          const statusRes = await fetch(
            `/api/slidespeak/status/${encodeURIComponent(startData.taskId)}`,
          );
          const statusData = (await statusRes.json().catch(() => ({}))) as {
            status?: string;
            requestId?: string;
            error?: string;
          };
          if (!statusRes.ok) {
            throw new Error(statusData.error || 'SlideSpeak status check failed.');
          }
          if (statusData.status === 'FAILURE' || statusData.status === 'FAILED') {
            throw new Error('SlideSpeak could not generate the presentation.');
          }
          if (statusData.status === 'SUCCESS' && statusData.requestId) {
            requestId = statusData.requestId;
            break;
          }
        }
        if (!requestId) {
          throw new Error('SlideSpeak timed out while building the presentation.');
        }

        const dlRes = await fetch(
          `/api/slidespeak/download/${encodeURIComponent(requestId)}`,
        );
        const dlData = (await dlRes.json().catch(() => ({}))) as {
          url?: string;
          error?: string;
        };
        if (!dlRes.ok || !dlData.url) {
          throw new Error(dlData.error || 'Failed to get SlideSpeak download link.');
        }

        externalUrl = dlData.url;
        const a = document.createElement('a');
        a.href = dlData.url;
        a.download = `${(finalSpec.title || wf.topic).toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'slidespeak-deck'}.pptx`;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();

        generatedFile = await generateApprovedPresentation({
          spec: finalSpec,
          topic: wf.topic,
          slideCount: finalSpec.slides?.length || wf.slideCount,
          theme: finalSpec.theme || wf.theme,
          language: 'auto',
          autoDownload: false,
        });
        statusNote = 'Built on SlideSpeak from your approved script and started the .PPTX download.';
        finalContent = `Your **SlideSpeak** presentation **${generatedFile.filename}** is ready and downloading now.`;
      } else {
        generatedFile = await generateApprovedPresentation({
          spec: finalSpec,
          topic: wf.topic,
          slideCount: finalSpec.slides?.length || wf.slideCount,
          theme: finalSpec.theme || wf.theme,
          language: 'auto',
          autoDownload: true,
        });

        if (provider === 'slidespeak') {
          statusNote =
            'SlideSpeak API key is not configured on this server yet, so your editable .PPTX was generated directly from your approved script and downloaded. You can also copy the script and open SlideSpeak.';
          finalContent = `Created **${generatedFile.filename}** directly from your approved script and started the download.\n\n*Note: SlideSpeak API isn't configured on this server yet, so you can also copy the approved script below and open SlideSpeak anytime.*`;
        } else {
          statusNote =
            'Built your approved script into an editable .PPTX with visuals, charts, and speaker notes — ready to download or edit in Studio.';
          finalContent = `Created your **DeepArena-style** editable presentation **${generatedFile.filename}** from your approved script and started the download.\n\nYou can re-download it, open it in **Presentation Studio** to edit, or copy the script below to open on DeepArena.`;
        }
      }

      if (isVerifiedCloud && firebaseUser) {
        await saveArtifactRecord(
          {
            id: makeSafeId('deck'),
            type: 'pptx',
            title: generatedFile.title,
            summary: generatedFile.summary.slice(0, 400),
            metadata: {
              presentation: generatedFile.presentationSpec,
              ...(generatedFile.presentationId
                ? { presentationId: generatedFile.presentationId }
                : {}),
            },
          },
          firebaseUser.uid,
        ).catch(() => {});
      }

      updateChatMessageById(
        convId,
        messageId,
        (m) => ({
          ...m,
          model: generatedFile.modelUsed || m.model,
          content: finalContent,
          generatedFile,
          pptWorkflow: {
            ...(m.pptWorkflow || wf),
            provider,
            stage: 'completed',
            scriptText: editedScript,
            presentationSpec: generatedFile.presentationSpec || finalSpec,
            externalUrl,
            statusNote,
            error: undefined,
          },
        }),
        true,
      );

      if (generatedFile.title && !autoTitledIdsRef.current.has(convId)) {
        autoTitledIdsRef.current.add(convId);
        void applyConversationTitle(
          convId,
          cleanGeneratedTitle(generatedFile.title, generatedFile.title),
        );
      }
    } catch (err) {
      const errMsg =
        err instanceof Error ? err.message : 'Unable to build presentation.';
      updateChatMessageById(
        convId,
        messageId,
        (m) => ({
          ...m,
          content: `Could not finish building the **${providerLabel}** presentation: ${errMsg}`,
          pptWorkflow: {
            ...(m.pptWorkflow || wf),
            provider,
            stage: 'error',
            error: errMsg,
          },
        }),
        false,
      );
    }
  };

  const handlePptRegenerateScript = (
    messageId: string,
    provider: PptWorkflowProvider,
  ) => {
    void handlePptChooseProvider(messageId, provider);
  };

  const handleSendMessage = async ({
    text,
    attachments,
    model,
    thinkingLevel,
    useSearch,
    outputTarget,
    parentMessageId,
  }: {
    text: string;
    attachments: ChatAttachment[];
    model: string;
    thinkingLevel: ThinkingDepth;
    useSearch: boolean;
    outputTarget: ChatOutputTarget;
    parentMessageId?: string;
  }) => {
    let convId = activeConversationId;
    let currentHistory = activeMessages;

    let persistUserPromise: Promise<unknown> = Promise.resolve();
    if (!convId) {
      convId = makeSafeId('conv');
      const newConv: Conversation = {
        id: convId,
        userId: firebaseUser?.uid || 'guest',
        title: buildInitialThemeTitle(text, attachments),
        mode: 'chat',
        model,
        language: preferences.language,
        pinned: false,
        messageCount: 0,
        lastMessagePreview: text.slice(0, 120),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setActiveConversationId(convId);
      currentHistory = [];
      if (isVerifiedCloud && firebaseUser) {
        persistUserPromise = createConversationRecord(newConv).catch(() => {});
      } else {
        setGuestConversations((prev) => [newConv, ...prev]);
      }
    }

    const userMsg: ChatMessage = {
      id: makeSafeId('msg'),
      conversationId: convId,
      role: 'user',
      content: text || `Analyze attached file(s): ${attachments.map((a) => a.name).join(', ')}`,
      parentMessageId,
      attachments: attachments.map((a) => ({ name: a.name, mimeType: a.mimeType, size: a.size })),
      createdAt: Date.now(),
    };

    const nextHistory = [...currentHistory, userMsg];
    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({ ...prev, [convId!]: nextHistory }));
    } else if (firebaseUser) {
      setCloudMessages(nextHistory);
      persistUserPromise = persistUserPromise
        .then(() => saveMessageRecord(userMsg, firebaseUser.uid))
        .catch(() => {});
    }

    // Continue active chat PPT workflow if the user replies with provider choice or approval
    const lastAssistant = [...currentHistory]
      .reverse()
      .find((m) => m.role === 'assistant' && m.pptWorkflow);
    if (lastAssistant?.pptWorkflow && text.trim()) {
      const lowerText = text.trim().toLowerCase();
      if (lastAssistant.pptWorkflow.stage === 'choose-provider') {
        const picked: PptWorkflowProvider | null = /\b(slide\s*speak|slidespeak)\b/i.test(lowerText)
          ? 'slidespeak'
          : /\b(deep\s*arena|deeparena)\b/i.test(lowerText)
            ? 'deeparena'
            : null;
        if (picked) {
          await persistUserPromise.catch(() => {});
          await handlePptChooseProvider(lastAssistant.id, picked, convId, lastAssistant);
          return;
        }
      } else if (
        lastAssistant.pptWorkflow.stage === 'awaiting-approval' &&
        text.trim().length <= 60 &&
        /\b(approve|approved|looks good|yes|ok|okay|go ahead|proceed|create it|build it|export it)\b|موافق|اعتمد|ابدأ|نعم|تمام/i.test(
          lowerText,
        )
      ) {
        await persistUserPromise.catch(() => {});
        await handlePptApproveScript(
          lastAssistant.id,
          lastAssistant.pptWorkflow.scriptText || '',
          convId,
          lastAssistant,
        );
        return;
      }
    }

    const directFormat =
      outputTarget !== 'auto' ? outputTarget : detectDirectFileIntent(text);
    if (directFormat === 'pptx') {
      const parsedOpts = parsePresentationOptions(text);
      const choiceMsg: ChatMessage = {
        id: makeSafeId('msg'),
        conversationId: convId,
        role: 'assistant',
        content:
          'Sure! Choose which option you want to use — **SlideSpeak** or **DeepArena**. Once you pick one, I will write a slide-by-slide script for your approval before building and exporting your downloadable **.PPTX**.',
        model,
        pptWorkflow: {
          stage: 'choose-provider',
          topic: parsedOpts.topic || text.trim().slice(0, 80) || 'Presentation',
          slideCount: parsedOpts.slideCount,
          theme: parsedOpts.theme,
        },
        createdAt: Date.now(),
      };

      if (!isVerifiedCloud) {
        setGuestMessagesMap((prev) => ({
          ...prev,
          [convId!]: [...(prev[convId!] || []), choiceMsg],
        }));
        setGuestConversations((prev) =>
          prev.map((c) =>
            c.id === convId
              ? {
                  ...c,
                  messageCount: nextHistory.length + 1,
                  lastMessagePreview: choiceMsg.content.slice(0, 120),
                  updatedAt: Date.now(),
                }
              : c,
          ),
        );
      } else if (firebaseUser) {
        setCloudMessages((prev) => [...prev, choiceMsg]);
        await persistUserPromise.catch(() => {});
        await saveMessageRecord(choiceMsg, firebaseUser.uid).catch(() => {});
        await updateConversationRecord(convId, {
          messageCount: nextHistory.length + 1,
          lastMessagePreview: choiceMsg.content.slice(0, 120),
        }).catch(() => {});
      }
      return;
    }

    if (directFormat) {
      await runDirectFileGeneration(
        convId,
        nextHistory,
        text || attachments.map((a) => a.name).join(', '),
        attachments,
        directFormat,
        model,
        persistUserPromise,
      );
      return;
    }

    await runChatCompletion(
      convId,
      nextHistory,
      attachments,
      model,
      thinkingLevel,
      useSearch,
      persistUserPromise,
    );
  };

  const handleEditAndResend = async (messageId: string, newText: string) => {
    if (!activeConversationId || !newText.trim()) return;
    const idx = activeMessages.findIndex((m) => m.id === messageId);
    if (idx < 0) return;
    const truncated = activeMessages.slice(0, idx);
    const updatedUserMsg: ChatMessage = {
      ...activeMessages[idx],
      id: makeSafeId('msg'),
      content: newText.trim(),
      createdAt: Date.now(),
    };
    const nextHistory = [...truncated, updatedUserMsg];
    let persistUserPromise: Promise<unknown> = Promise.resolve();
    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({ ...prev, [activeConversationId]: nextHistory }));
    } else if (firebaseUser) {
      setCloudMessages(nextHistory);
      persistUserPromise = saveMessageRecord(updatedUserMsg, firebaseUser.uid).catch(() => {});
    }
    await runChatCompletion(
      activeConversationId,
      nextHistory,
      [],
      selectedModel,
      'MINIMAL',
      false,
      persistUserPromise,
    );
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (!activeConversationId) return;
    const idx = activeMessages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const historyUpToUser = activeMessages.slice(0, idx);
    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [activeConversationId]: historyUpToUser,
      }));
    } else {
      setCloudMessages(historyUpToUser);
    }
    await runChatCompletion(
      activeConversationId,
      historyUpToUser,
      [],
      selectedModel,
      'MINIMAL',
      false,
    );
  };

  const handleBranchFromMessage = async (message: ChatMessage) => {
    const idx = activeMessages.findIndex((m) => m.id === message.id);
    const slice = idx >= 0 ? activeMessages.slice(0, idx + 1) : activeMessages;
    const branchConvId = makeSafeId('conv');
    const branchConv: Conversation = {
      id: branchConvId,
      userId: firebaseUser?.uid || 'guest',
      title: `Branch · ${message.content.slice(0, 42)}`,
      mode: 'chat',
      model: selectedModel,
      language: preferences.language,
      pinned: false,
      messageCount: slice.length,
      lastMessagePreview: message.content.slice(0, 120),
    };

    if (isVerifiedCloud && firebaseUser) {
      await createConversationRecord(branchConv);
      for (const m of slice) {
        await saveMessageRecord(
          { ...m, id: makeSafeId('msg'), conversationId: branchConvId, parentMessageId: message.id },
          firebaseUser.uid,
        );
      }
    } else {
      setGuestConversations((prev) => [branchConv, ...prev]);
      setGuestMessagesMap((prev) => ({
        ...prev,
        [branchConvId]: slice.map((m) => ({ ...m, conversationId: branchConvId })),
      }));
    }
    setActiveConversationId(branchConvId);
  };

  const handleExportConversation = (format: 'md' | 'json') => {
    const content =
      format === 'json'
        ? JSON.stringify({ conversationId: activeConversationId, messages: activeMessages }, null, 2)
        : activeMessages
            .map((m) => `### ${m.role === 'user' ? 'User' : 'LUNA AI'}\n\n${m.content}`)
            .join('\n\n---\n\n');
    const blob = new Blob([content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `luna-chat-${activeConversationId || 'export'}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!authReady) {
    return <AppShellSkeleton />;
  }

  const modeTitleMap: Record<WorkspaceMode, string> = {
    chat: labels.aiChat,
    arena: labels.arenaTitle,
    models: labels.modelsTitle,
    images: labels.imagesTitle,
    data: labels.dataAnalysisTitle,
    api: labels.apiDocsTitle,
    research: labels.deepResearch,
    planning: labels.planningMode,
    humanizer: labels.textHumanizer,
    python: labels.pythonCompiler,
    documents: labels.documentStudio,
    presentations: labels.presentationStudio,
    science: labels.scienceQuizzesTitle,
    quran: labels.quranHadithTitle,
    files: labels.fileAnalysis,
    promo: labels.promoStudio,
  };

  const headerTitle =
    mode === 'chat' && activeConversation ? activeConversation.title : modeTitleMap[mode];

  const isHomeScreen = mode === 'chat' && activeMessages.length === 0;

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#FFFFFF] dark:bg-[#07080D] text-[#1A1D26] dark:text-[#F1F3F5]">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        mode={mode}
        onSelectMode={setMode}
        conversations={conversations}
        activeConversationId={activeConversationId}
        onSelectConversation={(conv) => {
          if (conv.id !== activeConversationId) {
            abortRef.current?.abort();
            setStreamingDraft(null);
            if (isVerifiedCloud) setCloudMessages([]);
          }
          setActiveConversationId(conv.id);
          setMode('chat');
        }}
        onNewChat={() => {
          abortRef.current?.abort();
          setStreamingDraft(null);
          setCloudMessages([]);
          setActiveConversationId(null);
        }}
        onTogglePinConversation={async (id, pinned) => {
          if (isVerifiedCloud) await updateConversationRecord(id, { pinned });
          else
            setGuestConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, pinned } : c)),
            );
        }}
        onRenameConversation={async (id, title) => {
          manuallyRenamedIdsRef.current.add(id);
          if (isVerifiedCloud) {
            setCloudConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, title } : c)),
            );
            await updateConversationRecord(id, { title });
          } else {
            setGuestConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, title } : c)),
            );
          }
        }}
        onDeleteConversation={async (id) => {
          if (activeConversationId === id) {
            abortRef.current?.abort();
            setStreamingDraft(null);
            setActiveConversationId(null);
          }
          if (isVerifiedCloud && firebaseUser) {
            await deleteConversationRecord(id, firebaseUser.uid);
          } else {
            setGuestConversations((prev) => prev.filter((c) => c.id !== id));
            setGuestMessagesMap((prev) => {
              const next = { ...prev };
              delete next[id];
              return next;
            });
          }
        }}
        language={preferences.language}
        theme={preferences.theme}
        onToggleTheme={cycleTheme}
        user={userProfile}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignOut={logoutUser}
      />

      <div className="relative flex-1 flex flex-col min-w-0 h-full">
        {/* Top Bar: floating transparent pill actions on Home Screen matching reference, subtle border in chats & tools */}
        <header
          className={`h-14 shrink-0 px-3 sm:px-5 flex items-center justify-between gap-3 z-20 ${
            isHomeScreen
              ? 'absolute inset-x-0 top-0 bg-transparent pointer-events-none'
              : 'border-b border-[#DDE3EE]/80 dark:border-white/[0.08] bg-[#FFFFFF]/90 dark:bg-[#0C0E14]/90 backdrop-blur-md'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 pointer-events-auto">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label={labels.openMenu}
              className="lg:hidden p-2 rounded-full text-[#5A6375] dark:text-[#C5C8CE] hover:bg-black/5 dark:hover:bg-white/10 transition-colors duration-150"
            >
              <Menu className="w-4 h-4" />
            </button>

            {mode !== 'chat' ? (
              <div className="flex items-center gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => setMode('chat')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6] hover:bg-[#F1F0F6] dark:hover:bg-[#18181D] transition-colors duration-150 shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
                  <span>{labels.backToChat}</span>
                </button>
                <span className="text-[#E6E5EE] dark:text-[#2A2A34]">/</span>
                <span className="font-display text-[13px] font-medium truncate text-[#14131A] dark:text-[#F2F2F6]">
                  {headerTitle}
                </span>
              </div>
            ) : (
              !isHomeScreen && (
                <span className="font-display text-[13px] font-medium truncate text-[#14131A] dark:text-[#F2F2F6]">
                  {headerTitle}
                </span>
              )
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0 pointer-events-auto">
            {mode === 'chat' && activeMessages.length > 0 && (
              <div className="relative shrink-0" ref={exportMenuRef}>
                <button
                  type="button"
                  onClick={() => setExportMenuOpen((o) => !o)}
                  aria-expanded={exportMenuOpen}
                  aria-label={labels.exportConversation}
                  title={labels.exportConversation}
                  className="p-2 rounded-full text-[#5A6375] dark:text-[#C5C8CE] hover:text-[#1A1D26] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors duration-150"
                >
                  <Download className="w-4 h-4" />
                </button>

                {exportMenuOpen && (
                  <div className="absolute end-0 top-full mt-1.5 w-44 rounded-xl border border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#1E1F22] shadow-xl p-1 z-30 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportConversation('md');
                      }}
                      className="w-full text-start px-3 py-1.5 rounded-lg text-xs font-medium text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      {labels.exportMarkdown}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleExportConversation('json');
                      }}
                      className="w-full text-start px-3 py-1.5 rounded-lg text-xs font-medium text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      {labels.exportJson}
                    </button>
                  </div>
                )}
              </div>
            )}

            {isHomeScreen && (
              <>
                <button
                  type="button"
                  onClick={() => setMode('promo')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F1F3F5] hover:bg-[#E4E7EC] dark:bg-[#1B1D22] dark:hover:bg-[#252830] border border-[#DDE3EE] dark:border-white/[0.06] text-[13px] font-medium text-[#1A1D26] dark:text-[#F1F3F5] transition-colors whitespace-nowrap"
                >
                  <Film className="w-3.5 h-3.5 text-[#5A6375] dark:text-[#D1D5DB]" />
                  <span>{labels.adStudio}</span>
                </button>
                {userProfile ? (
                  <button
                    type="button"
                    onClick={() => setMode('presentations')}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-[13px] font-medium transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{labels.presentations}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-[13px] font-medium transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{labels.signIn}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={cycleTheme}
                  title={labels.switchTheme}
                  aria-label={labels.switchTheme}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-full border border-dashed border-[#9AA0A6]/45 dark:border-white/25 text-[#5A6375] dark:text-[#D1D5DB] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                >
                  {preferences.theme === 'light' ? (
                    <Moon className="w-3.5 h-3.5" />
                  ) : (
                    <Sun className="w-3.5 h-3.5" />
                  )}
                </button>
              </>
            )}

            {!isHomeScreen && !userProfile && (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-3.5 py-1.5 rounded-full bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-xs font-medium transition-colors duration-150 whitespace-nowrap"
              >
                {labels.signIn}
              </button>
            )}
          </div>
        </header>

        {/* Unverified Email Banner (for new email/password registrations) */}
        {firebaseUser && !firebaseUser.emailVerified && (
          <div className="px-4 sm:px-6 py-2 bg-[#7C52DC]/10 dark:bg-[#9670F5]/15 border-b border-[#7C52DC]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Verify your email ({firebaseUser.email}) to activate real-time Firestore cloud sync.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sendEmailVerification(firebaseUser)}
                className="underline font-medium text-[#7C52DC] dark:text-[#B8A0FF]"
              >
                Resend email
              </button>
              <button
                type="button"
                onClick={async () => {
                  await firebaseUser.reload();
                  window.location.reload();
                }}
                className="px-2.5 py-1 rounded-lg bg-[#7C52DC] text-white font-medium"
              >
                I verified
              </button>
            </div>
          </div>
        )}

        {/* Active Workspace Viewport */}
        <main className="flex-1 min-h-0 overflow-hidden">
          <Suspense fallback={<WorkspaceSkeleton />}>
            {mode === 'chat' && (
              <ChatWorkspace
                messages={activeMessages}
                onSendMessage={handleSendMessage}
                onEditAndResend={handleEditAndResend}
                onRegenerate={handleRegenerate}
                onBranchFromMessage={handleBranchFromMessage}
                onExportConversation={handleExportConversation}
                onOpenGeneratedInStudio={(file) => {
                  if (file.format === 'pptx' && file.presentationSpec) {
                    setStudioDeckHandoff({
                      spec: file.presentationSpec,
                      key: Date.now(),
                      id: file.presentationId,
                    });
                    setMode('presentations');
                  } else if (file.documentSpec && (file.format === 'pdf' || file.format === 'docx')) {
                    setStudioDocHandoff({
                      format: file.format,
                      spec: file.documentSpec,
                      key: Date.now(),
                    });
                    setMode('documents');
                  }
                }}
                onPptChooseProvider={(msgId, provider) => {
                  void handlePptChooseProvider(msgId, provider);
                }}
                onPptApproveScript={(msgId, editedScript) => {
                  void handlePptApproveScript(msgId, editedScript);
                }}
                onPptRegenerateScript={handlePptRegenerateScript}
                onPptUpdateScriptDraft={handlePptUpdateScriptDraft}
                isStreaming={isStreaming}
                onStopStreaming={() => abortRef.current?.abort()}
                language={preferences.language}
                selectedModel={selectedModel}
                onSelectModel={handleModelChange}
                voiceName={preferences.voiceName}
                onSwitchMode={setMode}
                onOpenVoiceAssistant={() => setVoiceModalOpen(true)}
              />
            )}
            {mode === 'planning' && (
              <PlanningWorkspace
                uid={firebaseUser?.uid || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                savedPlans={plans}
                language={preferences.language}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            )}
            {mode === 'research' && (
              <ResearchWorkspace
                uid={firebaseUser?.uid || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                language={preferences.language}
                artifacts={artifacts}
              />
            )}
            {mode === 'humanizer' && <HumanizerWorkspace language={preferences.language} />}
            {mode === 'documents' && (
              <DocumentStudio
                uid={firebaseUser?.uid || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                language={preferences.language}
                artifacts={artifacts}
                initialDoc={studioDocHandoff}
              />
            )}
            {mode === 'presentations' && (
              <PresentationStudio
                uid={firebaseUser?.uid || null}
                userEmail={firebaseUser?.email || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                language={preferences.language}
                artifacts={artifacts}
                initialDeck={studioDeckHandoff}
              />
            )}
            {mode === 'science' && <ScienceQuizWorkspace />}
            {mode === 'quran' && <QuranWorkspace />}
            {mode === 'files' && <FileAnalysisWorkspace language={preferences.language} />}
            {mode === 'promo' && (
              <PromoStudio
                language={preferences.language}
                userEmail={firebaseUser?.email || null}
              />
            )}
            {mode === 'python' && <PythonCompilerWorkspace language={preferences.language} />}
            {mode === 'arena' && <ArenaWorkspace />}
            {mode === 'models' && (
              <ModelDirectoryWorkspace
                onUseModelInChat={(modelId) => {
                  handleModelChange(modelId);
                  setMode('chat');
                }}
                onSwitchMode={setMode}
              />
            )}
            {mode === 'images' && <ImageStudioWorkspace />}
            {mode === 'data' && <DataAnalysisWorkspace />}
            {mode === 'api' && (
              <ApiDashboardWorkspace
                user={userProfile}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            )}
          </Suspense>
        </main>
      </div>

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        preferences={preferences}
        user={userProfile}
        onUpdatePreferences={async (prefs, displayName) => {
          setPreferences(prefs);
          if (prefs.defaultModel) {
            setSelectedModel(prefs.defaultModel);
          }
          if (firebaseUser && firebaseUser.emailVerified) {
            await saveUserPreferences(firebaseUser.uid, prefs, displayName);
            if (userProfile && displayName) {
              setUserProfile({ ...userProfile, displayName, preferences: prefs });
            }
          }
        }}
        onExportAllData={() => {
          const data = {
            exportedAt: new Date().toISOString(),
            preferences,
            conversations,
            plans,
            artifacts,
          };
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'luna-ai-data-export.json';
          a.click();
          URL.revokeObjectURL(url);
        }}
        onClearLocalConversations={() => {
          setGuestConversations([]);
          setGuestMessagesMap({});
          if (!isVerifiedCloud) setActiveConversationId(null);
        }}
      />

      <VoiceAssistantModal
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        language={preferences.language}
        voiceName={preferences.voiceName}
        onChangeVoice={(voiceName) => {
          const next = { ...preferences, voiceName };
          setPreferences(next);
          if (firebaseUser && firebaseUser.emailVerified) {
            saveUserPreferences(firebaseUser.uid, next).catch(() => {});
          }
        }}
      />

      <BirthdayOverlay />
    </div>
  );
}
