import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileSearch,
  FileText,
  Film,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Loader2,
  Mic,
  MicOff,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Square,
  Terminal,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { LunaLogo } from './LunaLogo';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ChatPptWorkflowCard } from './ChatPptWorkflowCard';
import { ChatPptCanvasPanel } from './ChatPptCanvasPanel';
import { GoogleSignInButton } from './GoogleSignInButton';
import { t } from '../i18n/translations';
import { getLunaModelInfo, LUNA_MODELS } from '../lib/models';
import {
  connectGoogleSlides,
  formatGoogleAuthError,
  getGoogleAccessToken,
  hasGoogleSlidesAccess,
  subscribeGoogleTokenStatus,
} from '../lib/firebase';
import {
  createGoogleSlidesAndExportPptx,
  exportExistingChatFile,
  exportMarkdownMessageDirectly,
} from '../lib/exportHelper';
import type {
  ChatAttachment,
  ChatMessage,
  Citation,
  GeneratedChatFile,
  LanguageCode,
  PptWorkflowProvider,
  ThinkingDepth,
  WorkspaceMode,
} from '../types/luna';

export type ChatOutputTarget = 'auto' | 'pdf' | 'docx' | 'pptx';

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  onSendMessage: (payload: {
    text: string;
    attachments: ChatAttachment[];
    model: string;
    thinkingLevel: ThinkingDepth;
    useSearch: boolean;
    outputTarget: ChatOutputTarget;
    parentMessageId?: string;
  }) => Promise<void>;
  onEditAndResend: (messageId: string, newText: string) => Promise<void>;
  onRegenerate: (assistantMessageId: string) => Promise<void>;
  onBranchFromMessage: (message: ChatMessage) => void;
  onExportConversation?: (format: 'md' | 'json') => void;
  onOpenGeneratedInStudio?: (file: GeneratedChatFile) => void;
  onPptChooseProvider?: (messageId: string, provider: PptWorkflowProvider) => void;
  onPptApproveScript?: (messageId: string, editedScript: string) => void;
  onPptRegenerateScript?: (messageId: string, provider: PptWorkflowProvider) => void;
  onPptUpdateScriptDraft?: (messageId: string, scriptText: string) => void;
  isStreaming: boolean;
  onStopStreaming: () => void;
  language: LanguageCode;
  selectedModel: string;
  onSelectModel: (model: string) => void;
  voiceName: string;
  onSwitchMode: (mode: WorkspaceMode) => void;
  onOpenVoiceAssistant: () => void;
}

type FeedbackValue = 'up' | 'down';

export function ChatWorkspace({
  messages,
  onSendMessage,
  onEditAndResend,
  onRegenerate,
  onBranchFromMessage,
  onOpenGeneratedInStudio,
  onPptChooseProvider,
  onPptApproveScript,
  onPptRegenerateScript,
  onPptUpdateScriptDraft,
  isStreaming,
  onStopStreaming,
  language,
  selectedModel,
  onSelectModel,
  voiceName,
  onSwitchMode,
  onOpenVoiceAssistant,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [thinkingLevel] = useState<ThinkingDepth>('MINIMAL');
  const [outputTarget, setOutputTarget] = useState<ChatOutputTarget>('auto');
  const [useSearch, setUseSearch] = useState(false);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);
  const [moreUploadsOpen, setMoreUploadsOpen] = useState(false);
  const [openExportMenuMsgId, setOpenExportMenuMsgId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activePptPanelMsgId, setActivePptPanelMsgId] = useState<string | null>(null);
  const seenPptStageRef = useRef<Map<string, string>>(new Map());
  const [feedbackMap, setFeedbackMap] = useState<Record<string, FeedbackValue>>(() => {
    try {
      const saved = localStorage.getItem('luna_msg_feedback');
      return saved ? (JSON.parse(saved) as Record<string, FeedbackValue>) : {};
    } catch {
      return {};
    }
  });
  const [exportingMsgId, setExportingMsgId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState('');
  const [googleConnected, setGoogleConnected] = useState(() => hasGoogleSlidesAccess());
  const [pushingSlidesMsgId, setPushingSlidesMsgId] = useState<string | null>(null);
  const [slidesLinksByMsgId, setSlidesLinksByMsgId] = useState<Record<string, string>>({});
  const [slidesErrorByMsgId, setSlidesErrorByMsgId] = useState<Record<string, string>>({});

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachPopoverRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  const labels = t(language);
  const isEmptyState = messages.length === 0;

  useEffect(() => {
    setGoogleConnected(hasGoogleSlidesAccess());
    return subscribeGoogleTokenStatus((connected) => setGoogleConnected(connected));
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m.pptWorkflow) continue;
      const stage = m.pptWorkflow.stage;
      const prev = seenPptStageRef.current.get(m.id);
      if (prev !== stage) {
        seenPptStageRef.current.set(m.id, stage);
        if (
          stage === 'generating-script' ||
          stage === 'awaiting-approval' ||
          stage === 'building' ||
          stage === 'completed'
        ) {
          setActivePptPanelMsgId(m.id);
        }
      }
      break;
    }
  }, [messages]);

  useEffect(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!m.pptWorkflow) continue;
      const stage = m.pptWorkflow.stage;
      const prev = seenPptStageRef.current.get(m.id);
      if (prev !== stage) {
        seenPptStageRef.current.set(m.id, stage);
        if (
          stage === 'generating-script' ||
          stage === 'awaiting-approval' ||
          stage === 'building' ||
          stage === 'completed'
        ) {
          setActivePptPanelMsgId(m.id);
        }
      }
      break;
    }
  }, [messages]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [input]);

  useEffect(() => {
    if (!attachMenuOpen && !openExportMenuMsgId) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (attachPopoverRef.current && !attachPopoverRef.current.contains(target)) {
        setAttachMenuOpen(false);
        setMoreUploadsOpen(false);
      }
      const el = e.target as HTMLElement;
      if (!el.closest('[data-msg-export-menu]')) {
        setOpenExportMenuMsgId(null);
      }
    };
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAttachMenuOpen(false);
        setMoreUploadsOpen(false);
        setOpenExportMenuMsgId(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
    };
  }, [attachMenuOpen, openExportMenuMsgId]);

  const setFeedback = (msgId: string, val: FeedbackValue) => {
    setFeedbackMap((prev) => {
      const next = { ...prev };
      if (next[msgId] === val) {
        delete next[msgId];
      } else {
        next[msgId] = val;
      }
      try {
        localStorage.setItem('luna_msg_feedback', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };

  const handleFilesSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    for (const file of fileList.slice(0, 5)) {
      if (file.size > 10 * 1024 * 1024) continue;
      if (
        file.type.startsWith('text/') ||
        /\.(txt|md|csv|json|ts|tsx|js|jsx|py|html|css)$/i.test(file.name)
      ) {
        const textContent = await file.text();
        setAttachments((prev) => [
          ...prev,
          { name: file.name, mimeType: file.type || 'text/plain', size: file.size, textContent },
        ]);
      } else {
        const base64Data = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = String(reader.result || '');
            resolve(res.split(',')[1] || '');
          };
          reader.readAsDataURL(file);
        });
        setAttachments((prev) => [
          ...prev,
          {
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            base64Data,
          },
        ]);
      }
    }
    e.target.value = '';
  };

  const handleSubmit = async () => {
    const trimmed = input.trim();
    if (!trimmed && attachments.length === 0) return;
    if (isStreaming) return;
    const currentAttachments = attachments;
    const chosenTarget = outputTarget;
    setInput('');
    setAttachments([]);
    setOutputTarget('auto');
    await onSendMessage({
      text: trimmed,
      attachments: currentAttachments,
      model: selectedModel,
      thinkingLevel,
      useSearch,
      outputTarget: chosenTarget,
    });
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const toggleRecording = async () => {
    setVoiceError('');
    if (recording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.readAsDataURL(blob);
          });
          const res = await fetch('/api/gemini/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
              language: 'auto',
            }),
          });
          const data = await res.json();
          if (res.ok && data.transcript) {
            setInput((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
          } else {
            setVoiceError(data.error || 'Could not transcribe audio.');
          }
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : 'Transcription error.');
        } finally {
          setTranscribing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setVoiceError('Microphone permission denied or unavailable.');
    }
  };

  const handleReadAloud = async (msg: ChatMessage) => {
    if (speakingId === msg.id) {
      activeAudioRef.current?.pause();
      window.speechSynthesis?.cancel();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(msg.id);
    try {
      const res = await fetch('/api/gemini/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: msg.content.slice(0, 2500), voiceName }),
      });
      const data = await res.json();
      if (res.ok && data.audioDataUrl) {
        const audio = new Audio(data.audioDataUrl);
        activeAudioRef.current = audio;
        audio.onended = () => setSpeakingId(null);
        await audio.play();
        return;
      }
    } catch {
      // Fallback to browser SpeechSynthesis below
    }
    if ('speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(msg.content.slice(0, 2500));
      utter.onend = () => setSpeakingId(null);
      window.speechSynthesis.speak(utter);
    } else {
      setSpeakingId(null);
    }
  };

  const outputTargetLabel: Record<ChatOutputTarget, string> = {
    auto: 'Auto',
    pdf: 'PDF',
    docx: 'Word',
    pptx: 'PPTX',
  };

  const isMultiline = input.includes('\n') || input.length > 72;
  const hasPayload = Boolean(input.trim() || attachments.length > 0);
  const currentModelInfo = getLunaModelInfo(selectedModel);
  const compactModelLabel = currentModelInfo.shortLabel || currentModelInfo.label.replace(/^LUNA\s+/i, '').slice(0, 14);

  const renderComposer = (centered: boolean) => (
    <div className="w-full">
      {voiceError && (
        <div className="mb-2 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
          {voiceError}
        </div>
      )}

      {(attachments.length > 0 || useSearch || outputTarget !== 'auto') && (
        <div className="flex flex-wrap items-center gap-1.5 mb-2 px-1">
          {useSearch && (
            <button
              type="button"
              onClick={() => setUseSearch(false)}
              title="Disable Web Search"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#3B5CE6]/15 text-[#7BA0FF] border border-[#3B5CE6]/30"
            >
              <Search className="w-3 h-3" />
              <span>Search web</span>
              <X className="w-3 h-3" />
            </button>
          )}
          {outputTarget !== 'auto' && (
            <button
              type="button"
              onClick={() => setOutputTarget('auto')}
              title="Reset output format"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-[#3B5CE6]/15 text-[#7BA0FF] border border-[#3B5CE6]/30"
            >
              <FileText className="w-3 h-3" />
              <span>{outputTargetLabel[outputTarget]}</span>
              <X className="w-3 h-3" />
            </button>
          )}
          {attachments.map((att, idx) => {
            const isImage = att.mimeType.startsWith('image/') && att.base64Data;
            return (
              <div
                key={idx}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-[#F1F3F5] dark:bg-[#1E1F22] border border-[#DDE3EE] dark:border-white/[0.1] text-xs"
              >
                {isImage ? (
                  <img
                    src={`data:${att.mimeType};base64,${att.base64Data}`}
                    alt={att.name}
                    className="w-4 h-4 rounded object-cover shrink-0"
                  />
                ) : (
                  <Paperclip className="w-3 h-3 text-[#7BA0FF] shrink-0" />
                )}
                <span className="truncate max-w-[140px] font-medium">{att.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${att.name}`}
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-[#9AA0A6] hover:text-red-400 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Pill Composer matching the exact reference screenshot */}
      <div
        className={`relative flex ${
          isMultiline ? 'items-end rounded-[26px] py-2.5' : 'items-center rounded-full min-h-[58px] py-1.5'
        } gap-2 px-3 sm:px-3.5 bg-[#F4F6F9] dark:bg-[#1E1F22] border border-[#DDE3EE] dark:border-white/[0.08] shadow-[0_6px_30px_rgba(0,0,0,0.06)] dark:shadow-[0_10px_36px_rgba(0,0,0,0.42)] focus-within:border-[#3B5CE6]/60 dark:focus-within:border-white/[0.18] transition-colors duration-150`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={handleFilesSelected}
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFilesSelected}
        />

        {/* Left + / × Menu Button & Exact Grouped Popover */}
        <div className="relative shrink-0" ref={attachPopoverRef}>
          <button
            type="button"
            onClick={() => {
              setAttachMenuOpen((o) => {
                if (o) setMoreUploadsOpen(false);
                return !o;
              });
            }}
            title={attachMenuOpen ? 'Close menu' : 'Add files or tools'}
            aria-label={attachMenuOpen ? 'Close menu' : 'Add files or tools'}
            aria-expanded={attachMenuOpen}
            className="inline-flex items-center justify-center w-9 h-9 rounded-full text-[#4B5563] dark:text-[#E2E4E9] hover:bg-black/5 dark:hover:bg-white/[0.08] transition-colors duration-150"
          >
            {attachMenuOpen ? <X className="w-[19px] h-[19px]" /> : <Plus className="w-[19px] h-[19px]" />}
          </button>

          {attachMenuOpen && (
            <div
              role="menu"
              className={`absolute start-0 w-[248px] max-w-[calc(100vw-2.5rem)] rounded-2xl border border-[#DDE3EE] dark:border-white/[0.08] bg-white dark:bg-[#1E1F20] shadow-[0_14px_42px_rgba(0,0,0,0.18)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.65)] py-2 z-40 ${
                centered ? 'top-full mt-3' : 'bottom-full mb-3'
              }`}
            >
              {/* Group 1: Uploads & More */}
              <div className="px-1.5 space-y-0.5">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <Paperclip className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                  <span>{labels.uploadFiles}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    imageInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <ImageIcon className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                  <span>{labels.uploadImages}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setMoreUploadsOpen((v) => !v)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <span className="inline-flex items-center gap-3">
                    <MoreHorizontal className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                    <span>{labels.moreTools}</span>
                  </span>
                  <ChevronRight
                    className={`w-4 h-4 text-[#6B7280] dark:text-[#9AA0A6] transition-transform ${
                      moreUploadsOpen ? 'rotate-90' : ''
                    }`}
                  />
                </button>

                {moreUploadsOpen && (
                  <div className="ps-4 pe-1 pb-1 space-y-0.5">
                    {(
                      [
                        { id: 'humanizer', label: labels.textHumanizer, icon: Wand2 },
                        { id: 'python', label: labels.pythonCompiler, icon: Terminal },
                        { id: 'files', label: labels.fileAnalysis, icon: FileSearch },
                        { id: 'research', label: labels.deepResearch, icon: Compass },
                      ] as const
                    ).map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setAttachMenuOpen(false);
                            setMoreUploadsOpen(false);
                            onSwitchMode(item.id);
                          }}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] text-[#4B5563] dark:text-[#D1D5DB] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setAttachMenuOpen(false);
                        setMoreUploadsOpen(false);
                        onOpenVoiceAssistant();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12.5px] text-[#4B5563] dark:text-[#D1D5DB] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                    >
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{labels.voiceAssistant}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="my-1.5 mx-3 border-t border-[#E5E7EB] dark:border-white/[0.08]" />

              {/* Group 2: Real LUNA Actions (No image generation) */}
              <div className="px-1.5 space-y-0.5">
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={useSearch}
                  onClick={() => {
                    setUseSearch((v) => !v);
                    setAttachMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <span className="inline-flex items-center gap-3">
                    <Search className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                    <span>{labels.webSearch}</span>
                  </span>
                  {useSearch && <Check className="w-3.5 h-3.5 text-[#7BA0FF]" />}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onSwitchMode('presentations');
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <Layers className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                  <span>{labels.presentations}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOutputTarget('pdf');
                    setAttachMenuOpen(false);
                    textareaRef.current?.focus();
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <FileText className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                  <span>{labels.createPdf}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onSwitchMode('promo');
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <Film className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                  <span>{labels.createAdVideo}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAttachMenuOpen(false);
                    onSwitchMode('python');
                  }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13.5px] font-normal text-[#1A1D26] dark:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.07] transition-colors"
                >
                  <Terminal className="w-4 h-4 text-[#5A6375] dark:text-[#E2E4E9] shrink-0" />
                  <span>{labels.pythonCompiler}</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Center Input */}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={transcribing ? labels.transcribingAudio : labels.composerPlaceholder}
          rows={1}
          className="flex-1 min-w-0 resize-none bg-transparent text-[15px] leading-6 py-1.5 text-[#1A1D26] dark:text-[#F1F3F5] placeholder:text-[#6B7280] dark:placeholder:text-[#9AA0A6] focus:outline-none max-h-40"
        />

        {/* Right Controls: Auto Model Dropdown, Mic, and Send/Stop when active */}
        <div className="flex items-center gap-1 shrink-0">
          <div className="relative inline-flex items-center">
            <span className="pointer-events-none inline-flex items-center gap-1 ps-2.5 pe-1.5 py-1.5 text-[13px] font-medium text-[#374151] dark:text-[#E2E4E9] select-none">
              <span>{compactModelLabel}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#6B7280] dark:text-[#9AA0A6]" />
            </span>
            <select
              value={selectedModel}
              onChange={(e) => onSelectModel(e.target.value)}
              aria-label="Select AI Model"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            >
              {LUNA_MODELS.map((m) => (
                <option key={m.id} value={m.id} className="bg-white dark:bg-[#1E1F22] text-[#1A1D26] dark:text-[#F1F3F5]">
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={toggleRecording}
            title={recording ? 'Stop recording' : 'Voice input'}
            aria-label={recording ? 'Stop voice dictation' : 'Start voice dictation'}
            className={`inline-flex items-center justify-center w-9 h-9 rounded-full transition-colors duration-150 ${
              recording
                ? 'bg-red-500/20 text-red-400'
                : 'text-[#374151] dark:text-[#E2E4E9] hover:bg-black/5 dark:hover:bg-white/[0.08]'
            }`}
          >
            {recording ? <MicOff className="w-[18px] h-[18px]" /> : <Mic className="w-[18px] h-[18px]" />}
          </button>

          {isStreaming ? (
            <button
              type="button"
              onClick={onStopStreaming}
              aria-label={labels.stop}
              title={labels.stop}
              className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#1A1D26] dark:bg-[#F1F3F5] text-white dark:text-[#07080D] hover:opacity-90 transition-opacity"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          ) : (
            hasPayload && (
              <button
                type="button"
                onClick={handleSubmit}
                aria-label={labels.send}
                title={labels.send}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#3B5CE6] hover:bg-[#496BF0] text-white transition-colors"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );

  /* HOME SCREEN: Exact reference midnight-navy radial glow canvas, animated opening emblem, centered prompt, sleek dark pill, Chat / Task toggle */
  if (isEmptyState) {
    return (
      <div className="luna-home-canvas flex-1 h-full flex flex-col items-center justify-center px-4 sm:px-6 pb-14 pt-16 overflow-y-auto overflow-x-hidden">
        <div className="w-full max-w-[680px] mx-auto flex flex-col items-center">
          <div className="mb-6 luna-home-reveal">
            <LunaLogo size={48} showWordmark={false} variant="circle" animateOpening={true} />
          </div>

          <h1 className="luna-home-reveal-1 font-display text-[30px] sm:text-[38px] font-normal tracking-[-0.02em] text-center mb-8 text-[#1A1D26] dark:text-[#F1F3F5]">
            {labels.welcomeTitle}
          </h1>

          <div className="w-full luna-home-reveal-2">{renderComposer(true)}</div>

          {/* Chat | Task mode toggle directly beneath composer matching reference screenshot */}
          <div className="mt-5 flex items-center justify-center gap-2 luna-home-reveal-3">
            <button
              type="button"
              aria-pressed="true"
              className="px-4 py-1.5 rounded-full bg-[#E5E7EB] dark:bg-[#28292D] border border-[#D1D5DB] dark:border-white/[0.08] text-[13px] font-medium text-[#111827] dark:text-[#F1F3F5] transition-colors"
            >
              {labels.chatTab}
            </button>
            <button
              type="button"
              onClick={() => onSwitchMode('planning')}
              className="px-3.5 py-1.5 rounded-full text-[13px] font-medium text-[#5A6375] dark:text-[#9AA0A6] hover:text-[#111827] dark:hover:text-[#F1F3F5] hover:bg-black/5 dark:hover:bg-white/[0.05] transition-colors"
            >
              {labels.taskTab}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activePptMsg = activePptPanelMsgId
    ? messages.find((m) => m.id === activePptPanelMsgId && m.pptWorkflow)
    : undefined;

  /* CHAT SCREEN: Clean Centered Stream + Optional Live Side Presentation Window */
  return (
    <div className="flex h-full min-h-0 bg-[#FFFFFF] dark:bg-[#07080D] overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-x-hidden">
      <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 pt-5 pb-4">
        <div className="max-w-3xl mx-auto space-y-6 pb-2">
          {messages.map((msg, msgIndex) => {
            const isUser = msg.role === 'user';
            const isLastAssistantStreaming =
              !isUser && isStreaming && msgIndex === messages.length - 1;
            const isLatestMessage = msgIndex === messages.length - 1;
            const feedback = feedbackMap[msg.id];
            const msgModelInfo = getLunaModelInfo(msg.model || selectedModel);
            const requestedInfo =
              msg.requestedModel && msg.requestedModel !== msg.model
                ? getLunaModelInfo(msg.requestedModel)
                : null;
            const isGroqAnswer = msgModelInfo.provider === 'groq';

            return (
              <div
                key={msg.id}
                className={`group flex flex-col min-w-0 ${isUser ? 'items-end' : 'items-start'}`}
              >
                {!isUser && (
                  <div className="flex flex-wrap items-center gap-1.5 mb-1.5 text-xs text-[#5A6375] dark:text-[#98A2B3]">
                    <LunaLogo
                      size={20}
                      showWordmark={false}
                      variant="circle"
                      isAnswering={isLastAssistantStreaming}
                    />
                    {isGroqAnswer && (
                      <span
                        className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span className="font-display font-medium text-[#1A1D26] dark:text-[#EFF2F7]">
                      {msgModelInfo.label}
                    </span>
                    {msgModelInfo.engineName !== msgModelInfo.label && (
                      <span className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
                        · {msgModelInfo.engineName}
                      </span>
                    )}
                    {requestedInfo && requestedInfo.provider !== msgModelInfo.provider && (
                      <span className="text-[11px] text-[#8B93A7] dark:text-[#7D8597]">
                        · switched from {requestedInfo.shortLabel}
                        {msg.fallbackReason ? ` (${msg.fallbackReason})` : ''}
                      </span>
                    )}
                  </div>
                )}

                <div
                  className={`min-w-0 ${
                    isUser
                      ? 'max-w-[90%] sm:max-w-[78%] px-4 py-2.5 rounded-3xl bg-[#E8EEFD] dark:bg-[#1E2947] text-[#1A1D26] dark:text-[#EFF2F7]'
                      : 'w-full px-0.5 py-0.5 text-[#1A1D26] dark:text-[#EFF2F7]'
                  }`}
                >
                  {msg.attachments && msg.attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2 text-xs text-[#666474] dark:text-[#9492A2]">
                      {msg.attachments.map((att, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[10px] bg-white/80 dark:bg-[#18181D] border border-[#E6E5EE] dark:border-[#2A2A34]"
                        >
                          <Paperclip className="w-3 h-3 text-[#7C52DC] dark:text-[#9670F5]" />
                          <span className="truncate max-w-[180px]">{att.name}</span>
                        </span>
                      ))}
                    </div>
                  )}

                  {editingId === msg.id ? (
                    <div className="space-y-2 w-full min-w-[240px]">
                      <textarea
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        rows={3}
                        className="w-full p-2.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] text-sm focus:outline-none focus:border-[#7C52DC]"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-3 py-1.5 rounded-[10px] text-xs text-[#666474] dark:text-[#9492A2] hover:bg-black/5 dark:hover:bg-white/5"
                        >
                          {labels.cancel}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            onEditAndResend(msg.id, editValue);
                          }}
                          className="px-3 py-1.5 rounded-[10px] bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-medium hover:opacity-90"
                        >
                          {labels.saveAndResend}
                        </button>
                      </div>
                    </div>
                  ) : isUser ? (
                    <p
                      dir="auto"
                      className="text-[15px] leading-relaxed whitespace-pre-wrap break-words"
                    >
                      {msg.content}
                    </p>
                  ) : !msg.content && isLastAssistantStreaming ? (
                    <div
                      className="flex items-center gap-2.5 py-2"
                      aria-label="LUNA is generating a response"
                    >
                      <LunaLogo
                        size={26}
                        showWordmark={false}
                        variant="circle"
                        isAnswering={true}
                      />
                      <span className="text-xs font-medium text-[#666474] dark:text-[#9492A2]">
                        {labels.thinking}
                      </span>
                    </div>
                  ) : msg.content.startsWith('Error: ') && !isLastAssistantStreaming ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/25 px-3.5 py-3 text-sm text-red-700 dark:text-red-300">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                        <span className="leading-relaxed">
                          {msg.content.replace(/^Error:\s*/, '')}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRegenerate(msg.id)}
                        disabled={isStreaming}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-red-200 dark:border-red-800/70 bg-white dark:bg-[#18181D] text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors shrink-0 disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    </div>
                  ) : (
                    <div dir="auto" className="space-y-3 min-w-0">
                      <MarkdownRenderer
                        content={msg.content}
                        isStreaming={isLastAssistantStreaming}
                      />

                      {msg.pptWorkflow &&
                        onPptChooseProvider &&
                        onPptApproveScript &&
                        onPptRegenerateScript && (
                          <ChatPptWorkflowCard
                            messageId={msg.id}
                            workflow={msg.pptWorkflow}
                            onChooseProvider={onPptChooseProvider}
                            onApproveScript={onPptApproveScript}
                            onRegenerateScript={onPptRegenerateScript}
                            onUpdateScriptDraft={onPptUpdateScriptDraft}
                            onOpenWindow={(id) => setActivePptPanelMsgId(id)}
                          />
                        )}

                      {msg.generatedFile && (
                        <div className="rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#18181D] p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-[10px] bg-[#7C52DC]/10 dark:bg-[#9670F5]/15 text-[#7C52DC] dark:text-[#C4AEFF] flex items-center justify-center shrink-0 font-display text-xs font-bold uppercase">
                                {msg.generatedFile.format}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold truncate text-[#14131A] dark:text-[#F2F2F6]">
                                  {msg.generatedFile.filename}
                                </div>
                                <div className="text-[11px] text-[#666474] dark:text-[#9492A2] truncate tabular-nums">
                                  {msg.generatedFile.summary} ·{' '}
                                  {Math.max(1, Math.round(msg.generatedFile.sizeBytes / 1024))} KB
                                  {msg.generatedFile.format !== 'pdf' &&
                                  msg.generatedFile.sources &&
                                  msg.generatedFile.sources.length > 0
                                    ? ` · ${msg.generatedFile.sources.length} sources`
                                    : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {(msg.generatedFile.googleSlidesUrl || slidesLinksByMsgId[msg.id]) && (
                                <a
                                  href={msg.generatedFile.googleSlidesUrl || slidesLinksByMsgId[msg.id]}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-500/15"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>Open in Google Slides</span>
                                </a>
                              )}
                              {msg.generatedFile.format === 'pptx' &&
                                msg.generatedFile.presentationSpec &&
                                !(msg.generatedFile.googleSlidesUrl || slidesLinksByMsgId[msg.id]) &&
                                (googleConnected ? (
                                  <button
                                    type="button"
                                    disabled={pushingSlidesMsgId === msg.id}
                                    onClick={async () => {
                                      setPushingSlidesMsgId(msg.id);
                                      setSlidesErrorByMsgId((p) => ({ ...p, [msg.id]: '' }));
                                      try {
                                        const token =
                                          getGoogleAccessToken() || (await connectGoogleSlides());
                                        const res = await createGoogleSlidesAndExportPptx(
                                          msg.generatedFile!.presentationSpec!,
                                          token,
                                        );
                                        setSlidesLinksByMsgId((p) => ({
                                          ...p,
                                          [msg.id]: res.googleSlidesUrl,
                                        }));
                                      } catch (err) {
                                        setSlidesErrorByMsgId((p) => ({
                                          ...p,
                                          [msg.id]: formatGoogleAuthError(
                                            err,
                                            'Failed to create Google Slides deck.',
                                          ),
                                        }));
                                      } finally {
                                        setPushingSlidesMsgId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border border-[#7C52DC] dark:border-[#9670F5] text-xs font-medium text-[#7C52DC] dark:text-[#C4AEFF] hover:bg-[#7C52DC]/10 disabled:opacity-50"
                                  >
                                    {pushingSlidesMsgId === msg.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <Layers className="w-3.5 h-3.5" />
                                    )}
                                    <span>{labels.createInGoogleSlides}</span>
                                  </button>
                                ) : (
                                  <GoogleSignInButton
                                    compact
                                    disabled={pushingSlidesMsgId === msg.id}
                                    onClick={async () => {
                                      setPushingSlidesMsgId(msg.id);
                                      setSlidesErrorByMsgId((p) => ({ ...p, [msg.id]: '' }));
                                      try {
                                        const token = await connectGoogleSlides();
                                        const res = await createGoogleSlidesAndExportPptx(
                                          msg.generatedFile!.presentationSpec!,
                                          token,
                                        );
                                        setSlidesLinksByMsgId((p) => ({
                                          ...p,
                                          [msg.id]: res.googleSlidesUrl,
                                        }));
                                      } catch (err) {
                                        setSlidesErrorByMsgId((p) => ({
                                          ...p,
                                          [msg.id]: formatGoogleAuthError(
                                            err,
                                            'Google Slides connection cancelled.',
                                          ),
                                        }));
                                      } finally {
                                        setPushingSlidesMsgId(null);
                                      }
                                    }}
                                  />
                                ))}
                              {onOpenGeneratedInStudio && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const linkedUrl =
                                      msg.generatedFile!.googleSlidesUrl || slidesLinksByMsgId[msg.id];
                                    if (linkedUrl && msg.generatedFile!.presentationSpec) {
                                      onOpenGeneratedInStudio({
                                        ...msg.generatedFile!,
                                        googleSlidesUrl: linkedUrl,
                                        presentationSpec: {
                                          ...msg.generatedFile!.presentationSpec,
                                          googleSlidesUrl: linkedUrl,
                                        },
                                      });
                                    } else {
                                      onOpenGeneratedInStudio(msg.generatedFile!);
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs font-medium hover:border-[#7C52DC] transition-colors"
                                >
                                  Edit in Studio
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => exportExistingChatFile(msg.generatedFile!)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] bg-[#7C52DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 transition-opacity"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>Download .{msg.generatedFile.format.toUpperCase()}</span>
                              </button>
                            </div>
                          </div>
                          {slidesErrorByMsgId[msg.id] && (
                            <p className="text-[11px] text-red-500">{slidesErrorByMsgId[msg.id]}</p>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Grounded Citations (hidden for PDFs per user preference) */}
                  {msg.generatedFile?.format !== 'pdf' && msg.citations && msg.citations.length > 0 && (
                    <div className="mt-3.5 pt-2.5 border-t border-[#E6E5EE]/70 dark:border-[#2A2A34]/70">
                      <div className="text-[11px] font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
                        Sources ({msg.citations.length})
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                        {msg.citations.map((c: Citation, idx: number) => (
                          <a
                            key={idx}
                            href={c.uri}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] hover:border-[#7C52DC]/60 dark:hover:border-[#9670F5]/60 transition-colors duration-150"
                          >
                            <span className="truncate font-medium text-[#14131A] dark:text-[#F2F2F6]">
                              <span className="text-[#7C52DC] dark:text-[#B8A0FF] me-1.5 tabular-nums">
                                [{idx + 1}]
                              </span>
                              {c.title}
                            </span>
                            <ExternalLink className="w-3 h-3 shrink-0 text-[#666474] dark:text-[#9492A2]" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Compact Message Actions */}
                {(!isLastAssistantStreaming || msg.content.length > 0) && (
                  <div
                    className={`mt-1 flex flex-wrap items-center gap-0.5 text-xs text-[#666474] dark:text-[#8E8C9E] transition-opacity duration-150 ${
                      isLatestMessage || openExportMenuMsgId === msg.id
                        ? 'opacity-100'
                        : 'opacity-80 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(msg.content);
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1600);
                      }}
                      className="p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150"
                      title="Copy"
                      aria-label="Copy message"
                    >
                      {copiedId === msg.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {isUser ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(msg.id);
                          setEditValue(msg.content);
                        }}
                        className="p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150"
                        title="Edit & resend"
                        aria-label="Edit message"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onRegenerate(msg.id)}
                          disabled={isStreaming}
                          className="p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150 disabled:opacity-40"
                          title="Regenerate response"
                          aria-label="Regenerate response"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setFeedback(msg.id, 'up')}
                          aria-pressed={feedback === 'up'}
                          title={labels.helpful}
                          aria-label={labels.helpful}
                          className={`p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] transition-colors duration-150 ${
                            feedback === 'up'
                              ? 'text-[#7C52DC] dark:text-[#9670F5]'
                              : 'hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                          }`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => setFeedback(msg.id, 'down')}
                          aria-pressed={feedback === 'down'}
                          title={labels.notHelpful}
                          aria-label={labels.notHelpful}
                          className={`p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] transition-colors duration-150 ${
                            feedback === 'down'
                              ? 'text-red-500'
                              : 'hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                          }`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleReadAloud(msg)}
                          className={`p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] transition-colors duration-150 ${
                            speakingId === msg.id
                              ? 'text-[#7C52DC] dark:text-[#9670F5]'
                              : 'hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                          }`}
                          title="Listen"
                          aria-label="Listen to response"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => onBranchFromMessage(msg)}
                          className="p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150"
                          title="Branch conversation"
                          aria-label="Branch conversation"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                        </button>

                        {msg.content && !isStreaming && (
                          <div className="relative" data-msg-export-menu>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenExportMenuMsgId((cur) => (cur === msg.id ? null : msg.id))
                              }
                              title="Export response"
                              aria-label="Export response"
                              className="p-1.5 rounded-lg hover:bg-[#F1F0F6] dark:hover:bg-[#1C1C22] hover:text-[#14131A] dark:hover:text-[#F2F2F6] transition-colors duration-150"
                            >
                              {exportingMsgId?.startsWith(`${msg.id}_`) ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7C52DC] dark:text-[#9670F5]" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                            </button>

                            {openExportMenuMsgId === msg.id && (
                              <div className="absolute bottom-full end-0 mb-1.5 w-36 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] shadow-lg p-1 z-20 space-y-0.5">
                                {(['pdf', 'docx', 'pptx'] as const).map((fmt) => {
                                  const key = `${msg.id}_${fmt}`;
                                  return (
                                    <button
                                      key={fmt}
                                      type="button"
                                      disabled={exportingMsgId !== null}
                                      onClick={async () => {
                                        setOpenExportMenuMsgId(null);
                                        setExportingMsgId(key);
                                        try {
                                          const titleLine =
                                            msg.content
                                              .split('\n')
                                              .find((l) => l.trim().length > 0) || 'LUNA AI Output';
                                          const exportLang = /[\u0600-\u06FF]/.test(msg.content) ? 'ar' : 'en';
                                          const result = await exportMarkdownMessageDirectly(
                                            fmt,
                                            titleLine,
                                            msg.content,
                                            exportLang,
                                          );
                                          if (result?.googleSlidesUrl) {
                                            setSlidesLinksByMsgId((p) => ({
                                              ...p,
                                              [msg.id]: result.googleSlidesUrl!,
                                            }));
                                          }
                                        } finally {
                                          setExportingMsgId(null);
                                        }
                                      }}
                                      className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] hover:bg-[#F1F0F6] dark:hover:bg-[#23232C] disabled:opacity-40"
                                    >
                                      <span>
                                        {fmt === 'pdf'
                                          ? labels.exportPdf
                                          : fmt === 'docx'
                                            ? labels.exportWord
                                            : labels.exportSlides}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        )}

                        {slidesLinksByMsgId[msg.id] && !msg.generatedFile && (
                          <a
                            href={slidesLinksByMsgId[msg.id]}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Google Slides</span>
                          </a>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Fixed Bottom Composer */}
      <div className="shrink-0 px-3 sm:px-6 pb-4 pt-2 bg-[#FFFFFF] dark:bg-[#07080D]">
        <div className="max-w-3xl mx-auto w-full">{renderComposer(false)}</div>
      </div>
      </div>

      {activePptMsg?.pptWorkflow &&
        onPptChooseProvider &&
        onPptApproveScript &&
        onPptRegenerateScript && (
          <ChatPptCanvasPanel
            messageId={activePptMsg.id}
            workflow={activePptMsg.pptWorkflow}
            generatedFile={activePptMsg.generatedFile}
            onClose={() => setActivePptPanelMsgId(null)}
            onChooseProvider={onPptChooseProvider}
            onApproveScript={onPptApproveScript}
            onRegenerateScript={onPptRegenerateScript}
            onUpdateScriptDraft={onPptUpdateScriptDraft}
            onOpenInStudio={onOpenGeneratedInStudio}
          />
        )}
    </div>
  );
}
