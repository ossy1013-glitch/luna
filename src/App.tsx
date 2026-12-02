import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, type User } from 'firebase/auth';
import { ArrowLeft, Download, Menu } from 'lucide-react';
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
  subscribeProjects,
  subscribePublishedSites,
  updateConversationRecord,
} from './lib/firebase';
import { detectDirectFileIntent, generateDirectFile } from './lib/exportHelper';
import { t } from './i18n/translations';
import { Sidebar } from './components/Sidebar';
import { ChatWorkspace, type ChatOutputTarget } from './components/ChatWorkspace';
import { AuthModal } from './components/AuthModal';
import { SettingsModal } from './components/SettingsModal';
import { VoiceAssistantModal } from './components/VoiceAssistantModal';
import { AppShellSkeleton, WorkspaceSkeleton } from './components/WorkspaceSkeleton';
import type {
  ChatAttachment,
  ChatMessage,
  Citation,
  CodingProject,
  Conversation,
  DocumentSpec,
  ExecutionPlan,
  GeneratedArtifact,
  GeneratedChatFile,
  LanguageCode,
  PresentationSpec,
  PublishedSite,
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
const CodingAgentWorkspace = lazy(() =>
  import('./components/CodingAgentWorkspace').then((m) => ({ default: m.CodingAgentWorkspace })),
);
const WebsiteBuilderWorkspace = lazy(() =>
  import('./components/WebsiteBuilderWorkspace').then((m) => ({ default: m.WebsiteBuilderWorkspace })),
);
const DocumentStudio = lazy(() =>
  import('./components/DocumentStudio').then((m) => ({ default: m.DocumentStudio })),
);
const PresentationStudio = lazy(() =>
  import('./components/PresentationStudio').then((m) => ({ default: m.PresentationStudio })),
);
const ImageStudio = lazy(() =>
  import('./components/ImageStudio').then((m) => ({ default: m.ImageStudio })),
);
const FileAnalysisWorkspace = lazy(() =>
  import('./components/FileAnalysisWorkspace').then((m) => ({ default: m.FileAnalysisWorkspace })),
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);

const ADMIN_EMAIL = 'nity.sama@gmail.com';

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [preferences, setPreferences] = useState<UserPreferences>(() => {
    const savedTheme = (localStorage.getItem('luna_theme') as ThemeMode) || 'system';
    const savedLang = (localStorage.getItem('luna_language') as LanguageCode) || 'en';
    return { ...DEFAULT_PREFERENCES, theme: savedTheme, language: savedLang };
  });

  const [selectedModel, setSelectedModel] = useState<string>(
    () => preferences.defaultModel || 'gemini-3.1-flash-lite',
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
  const [guestConversations, setGuestConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [cloudMessages, setCloudMessages] = useState<ChatMessage[]>([]);
  const [guestMessagesMap, setGuestMessagesMap] = useState<Record<string, ChatMessage[]>>({});

  const [projects, setProjects] = useState<CodingProject[]>([]);
  const [publishedSites, setPublishedSites] = useState<PublishedSite[]>([]);
  const [plans, setPlans] = useState<ExecutionPlan[]>([]);
  const [artifacts, setArtifacts] = useState<GeneratedArtifact[]>([]);

  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [studioDocHandoff, setStudioDocHandoff] = useState<{
    format: 'pdf' | 'docx';
    spec: DocumentSpec;
    key: number;
  } | null>(null);
  const [studioDeckHandoff, setStudioDeckHandoff] = useState<{
    spec: PresentationSpec;
    key: number;
  } | null>(null);

  const isVerifiedCloud = Boolean(firebaseUser && firebaseUser.emailVerified);
  const isAdmin = Boolean(
    firebaseUser &&
      firebaseUser.emailVerified &&
      firebaseUser.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase(),
  );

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
            setPreferences(profile.preferences);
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
        setProjects([]);
        setPublishedSites([]);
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
    const unsubProjects = subscribeProjects(uid, setProjects);
    const unsubSites = subscribePublishedSites(uid, setPublishedSites);
    const unsubPlans = subscribePlans(uid, setPlans);
    const unsubArtifacts = subscribeArtifacts(uid, setArtifacts);
    return () => {
      unsubConvs();
      unsubProjects();
      unsubSites();
      unsubPlans();
      unsubArtifacts();
    };
  }, [firebaseUser?.uid, firebaseUser?.emailVerified]);

  useEffect(() => {
    if (!activeConversationId || !firebaseUser || !firebaseUser.emailVerified) {
      setCloudMessages([]);
      return;
    }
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
    if (isVerifiedCloud) return cloudMessages;
    return guestMessagesMap[activeConversationId] || [];
  }, [activeConversationId, isVerifiedCloud, cloudMessages, guestMessagesMap]);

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

  const runChatCompletion = async (
    convId: string,
    history: ChatMessage[],
    attachments: ChatAttachment[],
    model: string,
    thinkingLevel: ThinkingDepth,
    useSearch: boolean,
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

    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] || []), placeholderAssistant],
      }));
    } else {
      setCloudMessages((prev) => [...prev, placeholderAssistant]);
    }

    let accumulatedText = '';
    let finalModel = model;
    let finalCitations: Citation[] = [];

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
          language: preferences.language,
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
          let payload: { type?: string; text?: string; model?: string; citations?: Citation[]; error?: string };
          try {
            payload = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (payload.type === 'chunk') {
            accumulatedText += payload.text || '';
            const updater = (list: ChatMessage[]) =>
              list.map((m) => (m.id === assistantMsgId ? { ...m, content: accumulatedText } : m));
            if (!isVerifiedCloud) {
              setGuestMessagesMap((prev) => ({ ...prev, [convId]: updater(prev[convId] || []) }));
            } else {
              setCloudMessages(updater);
            }
          } else if (payload.type === 'done') {
            finalModel = payload.model || model;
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
      setIsStreaming(false);
      abortRef.current = null;
    }

    const finalAssistantMsg: ChatMessage = {
      ...placeholderAssistant,
      content: accumulatedText || 'Stopped.',
      model: finalModel,
      citations: finalCitations,
    };

    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: (prev[convId] || []).map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m)),
      }));
      setGuestConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messageCount: history.length + 1,
                lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
              }
            : c,
        ),
      );
    } else if (firebaseUser) {
      await saveMessageRecord(finalAssistantMsg, firebaseUser.uid).catch(() => {});
      await updateConversationRecord(convId, {
        messageCount: history.length + 1,
        lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
      }).catch(() => {});
    }
  };

  const runDirectFileGeneration = async (
    convId: string,
    history: ChatMessage[],
    promptText: string,
    attachments: ChatAttachment[],
    format: 'pdf' | 'docx' | 'pptx',
    model: string,
  ) => {
    setIsStreaming(true);
    const assistantMsgId = makeSafeId('msg');
    const formatLabel = format === 'docx' ? 'Word (.docx)' : format === 'pptx' ? 'PowerPoint (.pptx)' : 'PDF';
    const placeholderAssistant: ChatMessage = {
      id: assistantMsgId,
      conversationId: convId,
      role: 'assistant',
      content: `Searching live sources and generating your **${formatLabel}** file directly...`,
      model,
      createdAt: Date.now(),
    };

    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: [...(prev[convId] || []), placeholderAssistant],
      }));
    } else {
      setCloudMessages((prev) => [...prev, placeholderAssistant]);
    }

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
        language: preferences.language,
        contextText: contextText || undefined,
        useWebSearch: true,
        autoDownload: true,
      });

      const sourceNote =
        generatedFile.sources && generatedFile.sources.length > 0
          ? ` Researched across ${generatedFile.sources.length} live web sources (embedded in the file).`
          : '';

      finalText = generatedFile.googleSlidesUrl
        ? `Created your presentation in **Google Slides** and exported **${generatedFile.filename}**.${sourceNote}\n\n${generatedFile.summary}`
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
                ? { presentation: generatedFile.presentationSpec }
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
      content: finalText,
      citations: generatedFile?.sources,
      generatedFile,
    };

    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({
        ...prev,
        [convId]: (prev[convId] || []).map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m)),
      }));
      setGuestConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                messageCount: history.length + 1,
                lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
              }
            : c,
        ),
      );
    } else if (firebaseUser) {
      setCloudMessages((prev) =>
        prev.map((m) => (m.id === assistantMsgId ? finalAssistantMsg : m)),
      );
      await saveMessageRecord(finalAssistantMsg, firebaseUser.uid).catch(() => {});
      await updateConversationRecord(convId, {
        messageCount: history.length + 1,
        lastMessagePreview: finalAssistantMsg.content.slice(0, 120),
      }).catch(() => {});
    }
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

    if (!convId) {
      convId = makeSafeId('conv');
      const newConv: Conversation = {
        id: convId,
        userId: firebaseUser?.uid || 'guest',
        title: (text || attachments[0]?.name || 'New Conversation').slice(0, 80),
        mode: 'chat',
        model,
        language: preferences.language,
        pinned: false,
        messageCount: 0,
        lastMessagePreview: text.slice(0, 120),
      };
      setActiveConversationId(convId);
      currentHistory = [];
      if (isVerifiedCloud && firebaseUser) {
        await createConversationRecord(newConv);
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
      await saveMessageRecord(userMsg, firebaseUser.uid);
    }

    const directFormat =
      outputTarget !== 'auto' ? outputTarget : detectDirectFileIntent(text);
    if (directFormat) {
      await runDirectFileGeneration(
        convId,
        nextHistory,
        text || attachments.map((a) => a.name).join(', '),
        attachments,
        directFormat,
        model,
      );
      return;
    }

    await runChatCompletion(convId, nextHistory, attachments, model, thinkingLevel, useSearch);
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
    if (!isVerifiedCloud) {
      setGuestMessagesMap((prev) => ({ ...prev, [activeConversationId]: nextHistory }));
    } else if (firebaseUser) {
      setCloudMessages(nextHistory);
      await saveMessageRecord(updatedUserMsg, firebaseUser.uid);
    }
    await runChatCompletion(
      activeConversationId,
      nextHistory,
      [],
      selectedModel,
      'LOW',
      false,
    );
  };

  const handleRegenerate = async (assistantMessageId: string) => {
    if (!activeConversationId) return;
    const idx = activeMessages.findIndex((m) => m.id === assistantMessageId);
    if (idx <= 0) return;
    const historyUpToUser = activeMessages.slice(0, idx);
    await runChatCompletion(
      activeConversationId,
      historyUpToUser,
      [],
      selectedModel,
      'LOW',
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
    research: labels.deepResearch,
    planning: labels.planningMode,
    coding: labels.codingAgent,
    websites: labels.websiteBuilder,
    documents: labels.documentStudio,
    presentations: labels.presentationStudio,
    images: labels.imageStudio,
    files: labels.fileAnalysis,
    admin: labels.adminDashboard,
  };

  const headerTitle =
    mode === 'chat' && activeConversation ? activeConversation.title : modeTitleMap[mode];

  const isHomeScreen = mode === 'chat' && activeMessages.length === 0;

  return (
    <div className="h-screen w-full overflow-hidden flex bg-[#FFFFFF] dark:bg-[#121215] text-[#14131A] dark:text-[#F2F2F6]">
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
          setActiveConversationId(conv.id);
          setMode('chat');
        }}
        onNewChat={() => setActiveConversationId(null)}
        onTogglePinConversation={async (id, pinned) => {
          if (isVerifiedCloud) await updateConversationRecord(id, { pinned });
          else
            setGuestConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, pinned } : c)),
            );
        }}
        onRenameConversation={async (id, title) => {
          if (isVerifiedCloud) await updateConversationRecord(id, { title });
          else
            setGuestConversations((prev) =>
              prev.map((c) => (c.id === id ? { ...c, title } : c)),
            );
        }}
        onDeleteConversation={async (id) => {
          if (activeConversationId === id) setActiveConversationId(null);
          if (isVerifiedCloud && firebaseUser) await deleteConversationRecord(id, firebaseUser.uid);
          else setGuestConversations((prev) => prev.filter((c) => c.id !== id));
        }}
        language={preferences.language}
        theme={preferences.theme}
        onToggleTheme={cycleTheme}
        user={userProfile}
        isAdmin={isAdmin}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSignOut={logoutUser}
      />

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Whisper-quiet Top Bar (mobile drawer trigger on Home Screen, clean title/export in Chat, back link in Tools) */}
        <header
          className={`h-12 shrink-0 px-3 sm:px-5 flex items-center justify-between gap-3 ${
            isHomeScreen
              ? 'lg:hidden'
              : 'border-b border-[#E6E5EE]/70 dark:border-[#22222B] bg-[#FFFFFF]/90 dark:bg-[#121215]/90 backdrop-blur-md'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#F1F0F6] dark:hover:bg-[#18181D] transition-colors duration-150"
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
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Chat</span>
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

          {mode === 'chat' && activeMessages.length > 0 && (
            <div className="relative shrink-0" ref={exportMenuRef}>
              <button
                type="button"
                onClick={() => setExportMenuOpen((o) => !o)}
                aria-expanded={exportMenuOpen}
                aria-label="Export conversation"
                title="Export conversation"
                className="p-2 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6] hover:bg-[#F1F0F6] dark:hover:bg-[#18181D] transition-colors duration-150"
              >
                <Download className="w-4 h-4" />
              </button>

              {exportMenuOpen && (
                <div className="absolute end-0 top-full mt-1.5 w-44 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] shadow-xl p-1 z-30 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportConversation('md');
                    }}
                    className="w-full text-start px-3 py-1.5 rounded-lg text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:bg-[#F1F0F6] dark:hover:bg-[#23232C]"
                  >
                    Export Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportConversation('json');
                    }}
                    className="w-full text-start px-3 py-1.5 rounded-lg text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:bg-[#F1F0F6] dark:hover:bg-[#23232C]"
                  >
                    Export JSON (.json)
                  </button>
                </div>
              )}
            </div>
          )}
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
                    setStudioDeckHandoff({ spec: file.presentationSpec, key: Date.now() });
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
            {mode === 'coding' && (
              <CodingAgentWorkspace
                uid={firebaseUser?.uid || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                projects={projects}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            )}
            {mode === 'websites' && (
              <WebsiteBuilderWorkspace
                uid={firebaseUser?.uid || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                language={preferences.language}
                publishedSites={publishedSites}
                onRequireAuth={() => setAuthModalOpen(true)}
              />
            )}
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
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                language={preferences.language}
                artifacts={artifacts}
                initialDeck={studioDeckHandoff}
              />
            )}
            {mode === 'images' && (
              <ImageStudio
                uid={firebaseUser?.uid || null}
                emailVerified={Boolean(firebaseUser?.emailVerified)}
                artifacts={artifacts}
              />
            )}
            {mode === 'files' && <FileAnalysisWorkspace language={preferences.language} />}
            {mode === 'admin' && isAdmin && <AdminDashboard />}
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
    </div>
  );
}
