import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { LanguageCode } from '../types/luna';

interface HumanizerWorkspaceProps {
  language: LanguageCode;
}

type HumanizerTone =
  | 'natural'
  | 'casual'
  | 'professional'
  | 'academic'
  | 'storytelling'
  | 'concise';

type HumanizerIntensity = 'subtle' | 'balanced' | 'strong';

const TONE_OPTIONS: Array<{ id: HumanizerTone; label: string; desc: string }> = [
  { id: 'natural', label: 'Natural', desc: 'Balanced & authentic' },
  { id: 'casual', label: 'Casual', desc: 'Warm & conversational' },
  { id: 'professional', label: 'Professional', desc: 'Clear & confident' },
  { id: 'academic', label: 'Academic', desc: 'Scholarly without fluff' },
  { id: 'storytelling', label: 'Storytelling', desc: 'Vivid & engaging' },
  { id: 'concise', label: 'Concise', desc: 'Direct & punchy' },
];

const INTENSITY_OPTIONS: Array<{ id: HumanizerIntensity; label: string }> = [
  { id: 'subtle', label: 'Subtle' },
  { id: 'balanced', label: 'Balanced' },
  { id: 'strong', label: 'Strong Rewrite' },
];

const SAMPLE_TEXT =
  'In today’s fast-paced digital landscape, artificial intelligence plays a crucial role in transforming how organizations operate. Furthermore, it is important to note that leveraging advanced tools enables teams to delve deeper into complex workflows, ultimately fostering innovation and unlocking a rich tapestry of strategic opportunities. In conclusion, adopting these solutions is a testament to forward-thinking leadership.';

function countWords(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function HumanizerWorkspace({ language }: HumanizerWorkspaceProps) {
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [changesSummary, setChangesSummary] = useState<string[]>([]);
  const [modelUsed, setModelUsed] = useState<string | null>(null);
  const [tone, setTone] = useState<HumanizerTone>('natural');
  const [intensity, setIntensity] = useState<HumanizerIntensity>('balanced');
  const [preserveMeaning, setPreserveMeaning] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const isRtl = language === 'ar';
  const inputWords = useMemo(() => countWords(inputText), [inputText]);
  const outputWords = useMemo(() => countWords(outputText), [outputText]);
  const wordDiff = outputText ? outputWords - inputWords : 0;

  const handleHumanize = async (overrideText?: string) => {
    const source = (overrideText ?? inputText).trim();
    if (!source || loading) return;

    setLoading(true);
    setError('');
    setCopied(false);
    try {
      const res = await fetch('/api/humanizer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: source,
          tone,
          intensity,
          preserveMeaning,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        humanizedText?: string;
        changesSummary?: string[];
        modelUsed?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Failed to humanize text.');
      }
      setOutputText((data.humanizedText || '').trim());
      setChangesSummary(Array.isArray(data.changesSummary) ? data.changesSummary : []);
      setModelUsed(data.modelUsed || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to humanize text right now.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!outputText.trim()) return;
    await navigator.clipboard.writeText(outputText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!outputText.trim()) return;
    const blob = new Blob([outputText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'humanized-text.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#FFFFFF] dark:bg-[#07080D] text-[#1A1D26] dark:text-[#EFF2F7]"
    >
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#3B5CE6]/10 dark:bg-[#7BA0FF]/15 flex items-center justify-center">
                <Wand2 className="w-5 h-5 text-[#3B5CE6] dark:text-[#7BA0FF]" />
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">
                {isRtl ? 'أنسنة النصوص' : 'Text Humanizer'}
              </h1>
            </div>
            <p className="text-sm text-[#5A6375] dark:text-[#98A2B3] max-w-2xl">
              {isRtl
                ? 'حوّل النصوص الآلية أو الجامدة إلى كتابة طبيعية وسلسة بأسلوب بشري حقيقي مع الحفاظ على المعنى والدقة.'
                : 'Turn robotic or formulaic drafts into natural, readable, human-sounding writing while keeping your facts and voice intact.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInputText(SAMPLE_TEXT);
                setOutputText('');
                setChangesSummary([]);
                setError('');
              }}
              className="px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#1A1D26] dark:text-[#EFF2F7] hover:border-[#3B5CE6] dark:hover:border-[#7BA0FF] transition-colors"
            >
              {isRtl ? 'تجربة نص مثال' : 'Load Sample'}
            </button>
            <button
              type="button"
              onClick={() => {
                setInputText('');
                setOutputText('');
                setChangesSummary([]);
                setModelUsed(null);
                setError('');
              }}
              disabled={!inputText && !outputText}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] text-xs font-medium text-[#5A6375] dark:text-[#98A2B3] hover:text-red-500 hover:border-red-400 disabled:opacity-40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isRtl ? 'مسح' : 'Clear'}</span>
            </button>
          </div>
        </div>

        {/* Controls Bar */}
        <div className="rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#13161C] p-4 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  title={opt.desc}
                  onClick={() => setTone(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    tone === opt.id
                      ? 'bg-[#3B5CE6] dark:bg-[#7BA0FF] text-white dark:text-[#0D1016] shadow-sm'
                      : 'bg-white dark:bg-[#1A1E27] border border-[#DDE3EE] dark:border-[#2C3342] text-[#4B5563] dark:text-[#CBD5E1] hover:border-[#3B5CE6]/60'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#EEF2F7] dark:bg-[#0D1016] border border-[#DDE3EE] dark:border-[#2C3342]">
              {INTENSITY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setIntensity(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    intensity === opt.id
                      ? 'bg-white dark:bg-[#1A1E27] text-[#3B5CE6] dark:text-[#9FB8FF] shadow-sm'
                      : 'text-[#5A6375] dark:text-[#98A2B3]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[#DDE3EE]/70 dark:border-[#2C3342]/70">
            <label className="inline-flex items-center gap-2 text-xs text-[#4B5563] dark:text-[#CBD5E1] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={preserveMeaning}
                onChange={(e) => setPreserveMeaning(e.target.checked)}
                className="rounded border-[#CBD5E1] text-[#3B5CE6] focus:ring-[#3B5CE6]"
              />
              <span>
                {isRtl
                  ? 'الحفاظ الصارم على الحقائق والأرقام والمعنى الأصلي'
                  : 'Strictly preserve facts, numbers, and core meaning'}
              </span>
            </label>

            <button
              type="button"
              onClick={() => void handleHumanize()}
              disabled={loading || !inputText.trim()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#3B5CE6] hover:bg-[#2F4ED1] dark:bg-[#7BA0FF] dark:hover:bg-[#91B0FF] text-white dark:text-[#0D1016] text-xs font-semibold transition-colors disabled:opacity-45"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isRtl ? 'جارٍ التحسين...' : 'Humanizing...'}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>{isRtl ? 'تحسين النص بأسلوب بشري' : 'Humanize Text'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-xl border border-red-400/50 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Side-by-Side Editor */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Input Pane */}
          <div className="rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DDE3EE] dark:border-[#2C3342] flex items-center justify-between gap-2 bg-[#F8FAFC] dark:bg-[#1A1E27]">
              <span className="text-xs font-semibold">
                {isRtl ? 'النص الأصلي' : 'Original Text'}
              </span>
              <span className="text-[11px] text-[#6B7280] dark:text-[#98A2B3] tabular-nums">
                {inputWords} {isRtl ? 'كلمة' : 'words'} · {inputText.length} {isRtl ? 'حرف' : 'chars'}
              </span>
            </div>
            <textarea
              dir="auto"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                isRtl
                  ? 'الصق النص هنا لتحويله إلى صياغة طبيعية وسلسة...'
                  : 'Paste AI-generated or stiff text here to make it sound natural and human...'
              }
              className="w-full min-h-[320px] flex-1 p-4 bg-transparent text-sm leading-relaxed text-[#1A1D26] dark:text-[#EFF2F7] placeholder:text-[#94A3B8] focus:outline-none resize-none"
            />
          </div>

          {/* Output Pane */}
          <div className="rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] flex flex-col overflow-hidden">
            <div className="px-4 py-3 border-b border-[#DDE3EE] dark:border-[#2C3342] flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC] dark:bg-[#1A1E27]">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold">
                  {isRtl ? 'النص المحسّن' : 'Humanized Result'}
                </span>
                {modelUsed && (
                  <span className="text-[10px] font-medium px-2 py-0.5 rounded-md bg-[#3B5CE6]/10 dark:bg-[#7BA0FF]/15 text-[#3B5CE6] dark:text-[#9FB8FF]">
                    {modelUsed}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#6B7280] dark:text-[#98A2B3] tabular-nums">
                  {outputWords} {isRtl ? 'كلمة' : 'words'}
                  {outputText && wordDiff !== 0 ? ` (${wordDiff > 0 ? `+${wordDiff}` : wordDiff})` : ''}
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!outputText.trim()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-[11px] font-medium hover:border-[#3B5CE6] disabled:opacity-40 transition-colors"
                >
                  {copied ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copied ? (isRtl ? 'تم النسخ' : 'Copied') : isRtl ? 'نسخ' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={!outputText.trim()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#13161C] text-[11px] font-medium hover:border-[#3B5CE6] disabled:opacity-40 transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>.TXT</span>
                </button>
              </div>
            </div>

            <div className="min-h-[320px] flex-1 p-4 flex flex-col">
              {loading ? (
                <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-[#6B7280] dark:text-[#98A2B3]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#3B5CE6] dark:text-[#7BA0FF]" />
                  <span>{isRtl ? 'إعادة صياغة بأسلوب طبيعي...' : 'Polishing phrasing & rhythm...'}</span>
                </div>
              ) : outputText ? (
                <div
                  dir="auto"
                  className="text-sm leading-relaxed whitespace-pre-wrap text-[#1A1D26] dark:text-[#EFF2F7]"
                >
                  {outputText}
                </div>
              ) : (
                <div className="flex-1 flex items-center justify-center text-center text-xs text-[#94A3B8] px-6">
                  {isRtl
                    ? 'ستظهر النسخة البشرية الطبيعية هنا بعد الضغط على «تحسين النص».'
                    : 'Your rewritten, natural-sounding text will appear here.'}
                </div>
              )}
            </div>

            {outputText && (
              <div className="px-4 py-3 border-t border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC]/70 dark:bg-[#1A1E27]/60 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5 min-w-0">
                  {changesSummary.slice(0, 3).map((item, i) => (
                    <span
                      key={i}
                      className="text-[11px] text-[#4B5563] dark:text-[#CBD5E1] bg-white dark:bg-[#13161C] border border-[#DDE3EE] dark:border-[#2C3342] rounded-md px-2 py-0.5"
                    >
                      {item}
                    </span>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setInputText(outputText);
                    void handleHumanize(outputText);
                  }}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3B5CE6] dark:text-[#9FB8FF] hover:underline shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{isRtl ? 'تحسين مرة أخرى' : 'Run Another Pass'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
