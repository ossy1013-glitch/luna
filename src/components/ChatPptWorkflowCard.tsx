import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Layers,
  Loader2,
  PanelRightOpen,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { PptWorkflowProvider, PptWorkflowState } from '../types/luna';

interface ChatPptWorkflowCardProps {
  messageId: string;
  workflow: PptWorkflowState;
  onChooseProvider: (messageId: string, provider: PptWorkflowProvider) => void;
  onApproveScript: (messageId: string, editedScript: string) => void;
  onRegenerateScript: (messageId: string, provider: PptWorkflowProvider) => void;
  onUpdateScriptDraft?: (messageId: string, scriptText: string) => void;
  onOpenWindow?: (messageId: string) => void;
}

export function ChatPptWorkflowCard({
  messageId,
  workflow,
  onChooseProvider,
  onApproveScript,
  onRegenerateScript,
  onUpdateScriptDraft,
  onOpenWindow,
}: ChatPptWorkflowCardProps) {
  const [draft, setDraft] = useState(workflow.scriptText || '');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setDraft(workflow.scriptText || '');
  }, [workflow.scriptText]);

  const providerLabel =
    workflow.provider === 'slidespeak'
      ? 'SlideSpeak'
      : workflow.provider === 'deeparena'
        ? 'DeepArena'
        : '';
  const otherProvider: PptWorkflowProvider =
    workflow.provider === 'slidespeak' ? 'deeparena' : 'slidespeak';
  const otherLabel = otherProvider === 'slidespeak' ? 'SlideSpeak' : 'DeepArena';

  const handleCopy = async () => {
    if (!draft.trim()) return;
    await navigator.clipboard.writeText(draft);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  if (workflow.stage === 'choose-provider') {
    return (
      <div className="mt-3 rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#161922] p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
              <Layers className="w-4 h-4 text-[#3B5CE6] dark:text-[#7BA0FF]" />
              <span>Choose where to build your presentation</span>
            </div>
            <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
              Topic: <strong className="text-[#1A1D26] dark:text-[#EFF2F7]">{workflow.topic}</strong> · {workflow.slideCount} slides · {workflow.theme} theme
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onChooseProvider(messageId, 'slidespeak')}
            className="text-start rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] p-3.5 hover:border-[#3B5CE6] dark:hover:border-[#7BA0FF] transition-colors space-y-1 group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#1A1D26] dark:text-[#EFF2F7] group-hover:text-[#3B5CE6] dark:group-hover:text-[#9FB8FF]">
                SlideSpeak
              </span>
              <Sparkles className="w-4 h-4 text-[#3B5CE6] dark:text-[#7BA0FF]" />
            </div>
            <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
              Opens a live SlideSpeak window right inside chat — review the script, approve, and export your .PPTX.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onChooseProvider(messageId, 'deeparena')}
            className="text-start rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] p-3.5 hover:border-[#3B5CE6] dark:hover:border-[#7BA0FF] transition-colors space-y-1 group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#1A1D26] dark:text-[#EFF2F7] group-hover:text-[#3B5CE6] dark:group-hover:text-[#9FB8FF]">
                DeepArena
              </span>
              <Layers className="w-4 h-4 text-[#3B5CE6] dark:text-[#7BA0FF]" />
            </div>
            <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
              Opens a live DeepArena window right inside chat — review the script, approve, and export your .PPTX.
            </p>
          </button>
        </div>
      </div>
    );
  }

  if (workflow.stage === 'generating-script') {
    return (
      <div className="mt-3 rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#161922] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563] dark:text-[#CBD5E1]">
        <div className="flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-[#3B5CE6] dark:text-[#7BA0FF] shrink-0" />
          <span>Writing your slide-by-slide script for <strong>{providerLabel}</strong>...</span>
        </div>
        {onOpenWindow && (
          <button
            type="button"
            onClick={() => onOpenWindow(messageId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] text-[11px] font-medium hover:border-[#3B5CE6]"
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
            <span>Show Window</span>
          </button>
        )}
      </div>
    );
  }

  if (workflow.stage === 'awaiting-approval') {
    return (
      <div className="mt-3 rounded-2xl border border-[#3B5CE6]/35 dark:border-[#7BA0FF]/35 bg-[#F8FAFC] dark:bg-[#161922] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-[#1A1D26] dark:text-[#EFF2F7]">
              Review &amp; Approve Script · {providerLabel}
            </div>
            <p className="text-[11px] text-[#5A6375] dark:text-[#98A2B3]">
              Edit any slide below or inside the side window, then approve to build and export your .PPTX right here.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] text-[11px] font-medium hover:border-[#3B5CE6] transition-colors"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy Script'}</span>
            </button>
            {onOpenWindow && (
              <button
                type="button"
                onClick={() => onOpenWindow(messageId)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#3B5CE6]/40 bg-[#3B5CE6]/10 text-[#3B5CE6] dark:text-[#8FB0FF] text-[11px] font-medium hover:bg-[#3B5CE6]/15 transition-colors"
              >
                <PanelRightOpen className="w-3 h-3" />
                <span>Open Window</span>
              </button>
            )}
          </div>
        </div>

        <textarea
          dir="auto"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            onUpdateScriptDraft?.(messageId, e.target.value);
          }}
          rows={8}
          className="w-full rounded-xl border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#0D1016] p-3 text-xs leading-relaxed text-[#1A1D26] dark:text-[#E2E8F0] focus:outline-none focus:border-[#3B5CE6]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onRegenerateScript(messageId, workflow.provider || 'deeparena')}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] text-[11px] font-medium hover:border-[#3B5CE6] transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Regenerate</span>
            </button>
            <button
              type="button"
              onClick={() => onChooseProvider(messageId, otherProvider)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] text-[11px] font-medium hover:border-[#3B5CE6] transition-colors"
            >
              <span>Switch to {otherLabel}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => onApproveScript(messageId, draft)}
            disabled={!draft.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#2F4ED1] dark:bg-[#7BA0FF] dark:hover:bg-[#91B0FF] text-white dark:text-[#0D1016] text-xs font-semibold transition-colors disabled:opacity-45"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Approve &amp; Build PPTX</span>
          </button>
        </div>
      </div>
    );
  }

  if (workflow.stage === 'building') {
    return (
      <div className="mt-3 rounded-2xl border border-[#DDE3EE] dark:border-[#2C3342] bg-[#F8FAFC] dark:bg-[#161922] px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563] dark:text-[#CBD5E1]">
        <div className="flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-[#3B5CE6] dark:text-[#7BA0FF] shrink-0" />
          <span>
            {workflow.statusNote || `${providerLabel} is building your presentation inside the side window...`}
          </span>
        </div>
        {onOpenWindow && (
          <button
            type="button"
            onClick={() => onOpenWindow(messageId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#3B5CE6]/40 bg-[#3B5CE6]/10 text-[#3B5CE6] dark:text-[#8FB0FF] text-[11px] font-medium"
          >
            <PanelRightOpen className="w-3.5 h-3.5" />
            <span>Watch Live</span>
          </button>
        )}
      </div>
    );
  }

  if (workflow.stage === 'error') {
    return (
      <div className="mt-3 rounded-2xl border border-red-400/50 bg-red-500/10 p-3.5 space-y-2">
        <p className="text-xs text-red-600 dark:text-red-300">
          {workflow.error || 'Could not complete the presentation workflow.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onChooseProvider(messageId, workflow.provider || 'deeparena')}
            className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#11131A] border border-red-400/40 text-xs font-medium hover:border-[#3B5CE6]"
          >
            Try Again
          </button>
        </div>
      </div>
    );
  }

  // completed
  return (
    <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
      <span className="text-[#1A1D26] dark:text-[#EFF2F7] min-w-0">
        {workflow.statusNote || `Finished inside ${providerLabel} workspace and ready to download.`}
      </span>
      <div className="flex items-center gap-1.5 shrink-0">
        {draft.trim() && (
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#DDE3EE] dark:border-[#2C3342] bg-white dark:bg-[#11131A] text-[11px] font-medium hover:border-[#3B5CE6]"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
            <span>{copied ? 'Copied' : 'Copy Script'}</span>
          </button>
        )}
        {onOpenWindow && (
          <button
            type="button"
            onClick={() => onOpenWindow(messageId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#3B5CE6]/40 bg-[#3B5CE6]/10 text-[#3B5CE6] dark:text-[#8FB0FF] text-[11px] font-medium hover:bg-[#3B5CE6]/15"
          >
            <PanelRightOpen className="w-3 h-3" />
            <span>View Slides Window</span>
          </button>
        )}
      </div>
    </div>
  );
}
