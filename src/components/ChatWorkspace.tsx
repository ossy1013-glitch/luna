import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileSearch,
  FileText,
  GitBranch,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  RotateCcw,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { GoogleSignInButton } from './GoogleSignInButton';
import { t } from '../i18n/translations';
import {
  connectGoogleSlides,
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
  onExportConversation: (format: 'md' | 'json') => void;
  onOpenGeneratedInStudio?: (file: GeneratedChatFile) => void;
  isStreaming: boolean;
  onStopStreaming: () => void;
  language: LanguageCode;
  defaultModel: string;
  voiceName: string;
  onSwitchMode: (mode: WorkspaceMode) => void;
  onOpenVoiceAssistant: () => void;
}

export function ChatWorkspace({
  messages,
  onSendMessage,
  onEditAndResend,
  onRegenerate,
  onBranchFromMessage,
  onExportConversation,
  onOpenGeneratedInStudio,
  isStreaming,
  onStopStreaming,
  language,
  defaultModel,
  voiceName,
  onSwitchMode,
  onOpenVoiceAssistant,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [model, setModel] = useState(defaultModel || 'gemini-3.1-flash-lite');
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingDepth>('MINIMAL');
  const [outputTarget, setOutputTarget] = useState<ChatOutputTarget>('auto');
  const [useSearch, setUseSearch] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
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

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);

  const labels = t(language);

  useEffect(() => {
    setGoogleConnected(hasGoogleSlidesAccess());
    return subscribeGoogleTokenStatus((connected) => setGoogleConnected(connected));
  }, []);

  useEffect(() => {
    setModel(defaultModel || 'gemini-3.1-flash-lite');
  }, [defaultModel]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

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
      model,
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
              language,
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

  const shortcuts = [
    {
      title: labels.shortcutChat,
      subtitle: 'Reasoning, writing, math, or code',
      icon: MessageSquare,
      action: () => setInput('Explain quantum error correction clearly with an intuitive analogy and Python example.'),
    },
    {
      title: labels.shortcutResearch,
      subtitle: 'Live web grounding with verified citations',
      icon: Globe,
      action: () => onSwitchMode('research'),
    },
    {
      title: labels.shortcutApp,
      subtitle: 'Autonomous multi-file engineering',
      icon: Code2,
      action: () => onSwitchMode('coding'),
    },
    {
      title: labels.shortcutPresentation,
      subtitle: 'Structured slides and real PPTX export',
      icon: Layers,
      action: () => onSwitchMode('presentations'),
    },
    {
      title: labels.shortcutDocument,
      subtitle: 'Reports, Word DOCX, and Excel XLSX',
      icon: FileSpreadsheet,
      action: () => onSwitchMode('documents'),
    },
    {
      title: labels.shortcutFile,
      subtitle: 'PDF, DOCX, XLSX, PPTX, and image analysis',
      icon: FileSearch,
      action: () => onSwitchMode('files'),
    },
  ];

  return (
    <div className="flex flex-col h-full">
      {/* Top Action Strip when active conversation */}
      {messages.length > 0 && (
        <div className="flex items-center justify-between px-4 sm:px-6 py-2.5 border-b border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#09090D]">
          <div className="text-xs text-[#777386] dark:text-[#92909F] tabular-nums">
            {messages.length} {messages.length === 1 ? 'message' : 'messages'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onExportConversation('md')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export MD</span>
            </button>
            <button
              type="button"
              onClick={() => onExportConversation('json')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>
          </div>
        </div>
      )}

      {/* Message Stream or Welcome Screen */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        {messages.length === 0 ? (
          <div className="max-w-3xl mx-auto pt-8 sm:pt-14 pb-8">
            <div className="text-center space-y-3 mb-10">
              <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#17151F] dark:text-[#F7F6FA]">
                {labels.welcomeTitle}
              </h1>
              <p className="text-base text-[#777386] dark:text-[#92909F] max-w-xl mx-auto">
                {labels.welcomeSubtitle}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {shortcuts.map((card) => {
                const Icon = card.icon;
                return (
                  <button
                    key={card.title}
                    type="button"
                    onClick={card.action}
                    className="group text-start p-4 rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] hover:border-[#8057DC] dark:hover:border-[#9670F5] transition-colors"
                  >
                    <Icon className="w-5 h-5 text-[#8057DC] dark:text-[#9670F5] mb-3" />
                    <div className="font-display text-sm font-semibold text-[#17151F] dark:text-[#F7F6FA]">
                      {card.title}
                    </div>
                    <div className="mt-1 text-xs text-[#777386] dark:text-[#92909F] leading-relaxed">
                      {card.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 ${
                      isUser
                        ? 'bg-[#F1EFF6] dark:bg-[#191922] border border-[#E4E1EE] dark:border-[#292936] text-[#17151F] dark:text-[#F7F6FA]'
                        : 'bg-transparent text-[#17151F] dark:text-[#F7F6FA] w-full'
                    }`}
                  >
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 mb-2 text-xs text-[#777386] dark:text-[#92909F]">
                        {msg.attachments.map((att, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1">
                            <Paperclip className="w-3 h-3" />
                            <span>{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {editingId === msg.id ? (
                      <div className="space-y-2 w-full min-w-[260px]">
                        <textarea
                          value={editValue}
                          onChange={(e) => setEditValue(e.target.value)}
                          rows={3}
                          className="w-full p-2.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] text-sm focus:outline-none focus:border-[#8057DC]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1.5 rounded-lg text-xs text-[#777386] dark:text-[#92909F]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(null);
                              onEditAndResend(msg.id, editValue);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-[#8057DC] dark:bg-[#9670F5] text-white text-xs font-medium"
                          >
                            Save & Resend
                          </button>
                        </div>
                      </div>
                    ) : isUser ? (
                      <p className="text-[15px] leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                    ) : (
                      <div className="space-y-3">
                        <MarkdownRenderer content={msg.content || (isStreaming ? '...' : '')} />

                        {msg.generatedFile && (
                          <div className="rounded-xl border border-[#8057DC]/35 dark:border-[#9670F5]/40 bg-white dark:bg-[#111116] p-3.5 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-[#8057DC]/10 dark:bg-[#9670F5]/15 text-[#8057DC] dark:text-[#B8A0FF] flex items-center justify-center shrink-0 font-display text-xs font-bold uppercase">
                                  {msg.generatedFile.format}
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold truncate text-[#17151F] dark:text-[#F7F6FA]">
                                    {msg.generatedFile.filename}
                                  </div>
                                  <div className="text-[11px] text-[#777386] dark:text-[#92909F] truncate">
                                    {msg.generatedFile.summary} ·{' '}
                                    {Math.max(1, Math.round(msg.generatedFile.sizeBytes / 1024))} KB
                                    {msg.generatedFile.sources && msg.generatedFile.sources.length > 0
                                      ? ` · ${msg.generatedFile.sources.length} web sources`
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
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-semibold hover:bg-emerald-500/15"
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
                                          const token = getGoogleAccessToken() || (await connectGoogleSlides());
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
                                            [msg.id]:
                                              err instanceof Error
                                                ? err.message
                                                : 'Failed to create Google Slides deck.',
                                          }));
                                        } finally {
                                          setPushingSlidesMsgId(null);
                                        }
                                      }}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#8057DC] dark:border-[#9670F5] text-xs font-medium text-[#8057DC] dark:text-[#B8A0FF] hover:bg-[#8057DC]/10 disabled:opacity-50"
                                    >
                                      {pushingSlidesMsgId === msg.id ? (
                                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <Layers className="w-3.5 h-3.5" />
                                      )}
                                      <span>Create in Google Slides</span>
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
                                            [msg.id]:
                                              err instanceof Error
                                                ? err.message
                                                : 'Google Slides connection cancelled.',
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
                                    className="px-2.5 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium hover:border-[#8057DC]"
                                  >
                                    Edit in Studio
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => exportExistingChatFile(msg.generatedFile!)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#8057DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90"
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

                    {msg.citations && msg.citations.length > 0 && (
                      <div className="mt-4 pt-3 border-t border-[#E4E1EE] dark:border-[#292936]">
                        <div className="text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
                          Sources
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                          {msg.citations.map((c: Citation, idx: number) => (
                            <a
                              key={idx}
                              href={c.uri}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[#8057DC] dark:text-[#B8A0FF] hover:underline"
                            >
                              <span>{c.title}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Message Action Controls */}
                  <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[#777386] dark:text-[#92909F]">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(msg.content);
                        setCopiedId(msg.id);
                        setTimeout(() => setCopiedId(null), 1600);
                      }}
                      className="p-1.5 rounded-lg hover:bg-[#F1EFF6] dark:hover:bg-[#191922] transition-colors"
                      title="Copy"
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
                        className="p-1.5 rounded-lg hover:bg-[#F1EFF6] dark:hover:bg-[#191922] transition-colors"
                        title="Edit message"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onRegenerate(msg.id)}
                          disabled={isStreaming}
                          className="p-1.5 rounded-lg hover:bg-[#F1EFF6] dark:hover:bg-[#191922] transition-colors disabled:opacity-40"
                          title="Regenerate response"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReadAloud(msg)}
                          className={`p-1.5 rounded-lg hover:bg-[#F1EFF6] dark:hover:bg-[#191922] transition-colors ${
                            speakingId === msg.id ? 'text-[#8057DC] dark:text-[#9670F5]' : ''
                          }`}
                          title="Listen"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onBranchFromMessage(msg)}
                          className="p-1.5 rounded-lg hover:bg-[#F1EFF6] dark:hover:bg-[#191922] transition-colors"
                          title="Branch conversation from here"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                        </button>

                        {msg.content && !isStreaming && (
                          <div className="inline-flex items-center gap-1 ms-1 ps-2 border-s border-[#E4E1EE] dark:border-[#292936]">
                            {(['pdf', 'docx', 'pptx'] as const).map((fmt) => {
                              const key = `${msg.id}_${fmt}`;
                              return (
                                <button
                                  key={fmt}
                                  type="button"
                                  disabled={exportingMsgId !== null}
                                    onClick={async () => {
                                      setExportingMsgId(key);
                                      try {
                                        const titleLine =
                                          msg.content.split('\n').find((l) => l.trim().length > 0) ||
                                          'LUNA AI Output';
                                        const result = await exportMarkdownMessageDirectly(
                                          fmt,
                                          titleLine,
                                          msg.content,
                                          language,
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
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md hover:bg-[#F1EFF6] dark:hover:bg-[#191922] text-[11px] font-medium text-[#777386] dark:text-[#92909F] hover:text-[#8057DC] dark:hover:text-[#B8A0FF] transition-colors disabled:opacity-40"
                                  title={`Download directly as ${fmt.toUpperCase()}`}
                                >
                                  {exportingMsgId === key ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <FileText className="w-3 h-3" />
                                  )}
                                  <span>{fmt === 'docx' ? 'Word' : fmt.toUpperCase()}</span>
                                </button>
                              );
                            })}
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
                          </div>
                        )}
                      </>
                    )}

                    {msg.model && !isUser && (
                      <span className="px-1.5 text-[11px] text-[#777386] dark:text-[#92909F]">
                        {msg.model}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Large Message Composer */}
      <div className="px-4 sm:px-6 pb-4 pt-2 bg-[#FAF9FC] dark:bg-[#09090D]">
        <div className="max-w-3xl mx-auto">
          {voiceError && (
            <div className="mb-2 text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2">
              {voiceError}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2.5">
              {attachments.map((att, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-[#111116] border border-[#E4E1EE] dark:border-[#292936] text-xs"
                >
                  <Paperclip className="w-3.5 h-3.5 text-[#8057DC] dark:text-[#9670F5]" />
                  <span className="truncate max-w-[160px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[#777386] hover:text-red-500"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-3 focus-within:border-[#8057DC] dark:focus-within:border-[#9670F5] transition-colors">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                transcribing ? 'Transcribing audio...' : labels.composerPlaceholder
              }
              rows={2}
              className="w-full resize-none bg-transparent text-[15px] text-[#17151F] dark:text-[#F7F6FA] placeholder:text-[#777386] dark:placeholder:text-[#92909F] focus:outline-none max-h-48"
            />

            <div className="mt-2 pt-2 border-t border-[#E4E1EE]/70 dark:border-[#292936]/70 flex flex-wrap items-center justify-between gap-2">
              {/* Left tools: Attachment, Image, Voice, Web Search, Model, Thinking */}
              <div className="flex flex-wrap items-center gap-1.5">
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
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Attach file"
                  className="p-2 rounded-xl text-[#777386] dark:text-[#92909F] hover:bg-[#F1EFF6] dark:hover:bg-[#191922] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  title="Upload image"
                  className="p-2 rounded-xl text-[#777386] dark:text-[#92909F] hover:bg-[#F1EFF6] dark:hover:bg-[#191922] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleRecording}
                  title={recording ? 'Stop recording' : 'Voice dictation'}
                  className={`p-2 rounded-xl transition-colors ${
                    recording
                      ? 'bg-red-500/15 text-red-500'
                      : 'text-[#777386] dark:text-[#92909F] hover:bg-[#F1EFF6] dark:hover:bg-[#191922] hover:text-[#17151F] dark:hover:text-[#F7F6FA]'
                  }`}
                >
                  {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={onOpenVoiceAssistant}
                  title={labels.voiceAssistant}
                  className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[#777386] dark:text-[#92909F] hover:bg-[#F1EFF6] dark:hover:bg-[#191922] hover:text-[#17151F] dark:hover:text-[#F7F6FA] transition-colors"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Voice</span>
                </button>

                <button
                  type="button"
                  onClick={() => setUseSearch(!useSearch)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                    useSearch
                      ? 'border-[#8057DC] dark:border-[#9670F5] bg-[#8057DC]/10 dark:bg-[#9670F5]/15 text-[#8057DC] dark:text-[#B8A0FF]'
                      : 'border-transparent text-[#777386] dark:text-[#92909F] hover:bg-[#F1EFF6] dark:hover:bg-[#191922]'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span className="whitespace-nowrap">{labels.webSearch}</span>
                </button>

                <select
                  value={outputTarget}
                  onChange={(e) => setOutputTarget(e.target.value as ChatOutputTarget)}
                  aria-label="Direct Output Format"
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium focus:outline-none transition-colors ${
                    outputTarget !== 'auto'
                      ? 'border-[#8057DC] dark:border-[#9670F5] bg-[#8057DC]/10 dark:bg-[#9670F5]/15 text-[#8057DC] dark:text-[#B8A0FF]'
                      : 'border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-[#17151F] dark:text-[#F7F6FA]'
                  }`}
                >
                  <option value="auto">Auto (Chat / File)</option>
                  <option value="pdf">Direct PDF</option>
                  <option value="docx">Direct Word (.docx)</option>
                  <option value="pptx">Direct PowerPoint (.pptx)</option>
                </select>

                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  aria-label="Select AI Model"
                  className="px-2.5 py-1.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-xs font-medium text-[#17151F] dark:text-[#F7F6FA] focus:outline-none"
                >
                  <option value="gemini-3.1-flash-lite">LUNA Swift (Fastest)</option>
                  <option value="gemini-4-hydrogen">LUNA Hydrogen</option>
                </select>

                <select
                  value={thinkingLevel}
                  onChange={(e) => setThinkingLevel(e.target.value as ThinkingDepth)}
                  aria-label="Reasoning Depth"
                  className="hidden sm:block px-2.5 py-1.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-xs font-medium text-[#17151F] dark:text-[#F7F6FA] focus:outline-none"
                >
                  <option value="MINIMAL">Instant</option>
                  <option value="LOW">Fast</option>
                  <option value="MEDIUM">Balanced</option>
                  <option value="HIGH">Deep</option>
                  <option value="XHIGH">Max</option>
                </select>
              </div>

              {/* Right action: Stop or Send */}
              {isStreaming ? (
                <button
                  type="button"
                  onClick={onStopStreaming}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#17151F] dark:bg-[#F7F6FA] text-white dark:text-[#09090D] text-xs font-semibold hover:opacity-90 transition-opacity"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{labels.stop}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={!input.trim() && attachments.length === 0}
                  aria-label={labels.send}
                  className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white hover:opacity-90 transition-opacity disabled:opacity-40"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
