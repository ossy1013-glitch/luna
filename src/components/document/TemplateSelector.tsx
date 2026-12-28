import { Check, Sparkles, X } from 'lucide-react';
import type { DocumentTemplateId } from '../../types/luna';
import { DOCUMENT_TEMPLATES } from '../../services/document/documentTemplates';

interface TemplateSelectorProps {
  selectedId: DocumentTemplateId;
  recommendedId?: DocumentTemplateId;
  onSelect: (id: DocumentTemplateId) => void;
  compact?: boolean;
  onClose?: () => void;
}

const COVER_MINI_STYLE: Record<string, string> = {
  'editorial-band': 'top-band',
  'executive-split': 'split',
  'classic-frame': 'frame',
  'academic-center': 'center',
  'cv-header': 'cv',
  'minimal-rule': 'minimal',
};

function TemplateMiniThumb({
  primary,
  accent,
  soft,
  coverStyle,
}: {
  primary: string;
  accent: string;
  soft: string;
  coverStyle: string;
}) {
  const mode = COVER_MINI_STYLE[coverStyle] || 'editorial-band';
  return (
    <div
      className="w-11 h-14 rounded-md border border-black/10 dark:border-white/10 bg-white overflow-hidden shrink-0 shadow-2xs relative"
      aria-hidden="true"
    >
      {mode === 'top-band' && (
        <>
          <div className="h-4 w-full" style={{ backgroundColor: `#${primary}` }} />
          <div className="h-0.5 w-full" style={{ backgroundColor: `#${accent}` }} />
          <div className="p-1.5 space-y-1">
            <div className="h-1 w-7 rounded-full" style={{ backgroundColor: `#${primary}`, opacity: 0.7 }} />
            <div className="h-0.5 w-full bg-slate-200 rounded-full" />
            <div className="h-0.5 w-5 bg-slate-200 rounded-full" />
            <div className="h-2.5 w-full rounded-[2px] mt-1" style={{ backgroundColor: `#${soft}` }} />
          </div>
        </>
      )}
      {mode === 'split' && (
        <div className="flex h-full">
          <div className="w-2.5 h-full" style={{ backgroundColor: `#${primary}` }} />
          <div className="flex-1 p-1.5 space-y-1">
            <div className="h-1.5 w-5 rounded-full" style={{ backgroundColor: `#${accent}` }} />
            <div className="h-0.5 w-full bg-slate-300 rounded-full" />
            <div className="h-0.5 w-4 bg-slate-200 rounded-full" />
            <div className="h-3 w-full rounded-[2px] mt-1.5" style={{ backgroundColor: `#${soft}` }} />
            <div className="h-0.5 w-full bg-slate-200 rounded-full" />
          </div>
        </div>
      )}
      {mode === 'frame' && (
        <div className="w-full h-full p-1">
          <div className="w-full h-full border p-1 flex flex-col justify-between" style={{ borderColor: `#${accent}` }}>
            <div className="space-y-1">
              <div className="h-1 w-6 mx-auto rounded-full" style={{ backgroundColor: `#${primary}` }} />
              <div className="h-0.5 w-4 mx-auto bg-slate-300 rounded-full" />
            </div>
            <div className="space-y-0.5">
              <div className="h-0.5 w-full bg-slate-200 rounded-full" />
              <div className="h-0.5 w-full bg-slate-200 rounded-full" />
              <div className="h-0.5 w-5 bg-slate-200 rounded-full" />
            </div>
          </div>
        </div>
      )}
      {mode === 'center' && (
        <div className="p-1.5 h-full flex flex-col items-center justify-center gap-1">
          <div className="h-0.5 w-5 rounded-full" style={{ backgroundColor: `#${accent}` }} />
          <div className="h-1.5 w-7 rounded-full" style={{ backgroundColor: `#${primary}` }} />
          <div className="h-0.5 w-5 bg-slate-300 rounded-full" />
          <div className="h-0.5 w-6 bg-slate-200 rounded-full mt-1" />
        </div>
      )}
      {mode === 'cv' && (
        <div className="p-1.5 space-y-1">
          <div className="flex items-center gap-1 pb-1 border-b" style={{ borderColor: `#${accent}` }}>
            <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: `#${primary}` }} />
            <div className="flex-1 space-y-0.5">
              <div className="h-1 w-full rounded-full" style={{ backgroundColor: `#${primary}` }} />
              <div className="h-0.5 w-4 bg-slate-300 rounded-full" />
            </div>
          </div>
          <div className="h-0.5 w-5 rounded-full" style={{ backgroundColor: `#${accent}` }} />
          <div className="h-0.5 w-full bg-slate-200 rounded-full" />
          <div className="h-0.5 w-full bg-slate-200 rounded-full" />
          <div className="h-0.5 w-5 rounded-full mt-1" style={{ backgroundColor: `#${accent}` }} />
          <div className="h-0.5 w-full bg-slate-200 rounded-full" />
        </div>
      )}
      {mode === 'minimal' && (
        <div className="p-1.5 space-y-1">
          <div className="h-1 w-4 rounded-full" style={{ backgroundColor: `#${accent}` }} />
          <div className="h-1.5 w-7 rounded-full" style={{ backgroundColor: `#${primary}` }} />
          <div className="h-[1px] w-full bg-slate-200 my-1" />
          <div className="h-0.5 w-full bg-slate-200 rounded-full" />
          <div className="h-0.5 w-6 bg-slate-200 rounded-full" />
          <div className="h-0.5 w-full bg-slate-200 rounded-full" />
        </div>
      )}
    </div>
  );
}

export function TemplateSelector({
  selectedId,
  recommendedId,
  onSelect,
  compact = false,
  onClose,
}: TemplateSelectorProps) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
          Document Template
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-[#64748B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:bg-[#F1F5F9] dark:hover:bg-[#1C202B] transition-colors"
            aria-label="Close template selector"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div
        className={`grid gap-2 ${
          compact
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5'
            : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
        }`}
      >
        {DOCUMENT_TEMPLATES.map((tpl) => {
          const active = tpl.id === selectedId;
          const isRecommended = recommendedId && tpl.id === recommendedId;
          return (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onSelect(tpl.id)}
              className={`group text-start p-2.5 rounded-xl border transition-all duration-150 flex items-start gap-2.5 relative ${
                active
                  ? 'border-[#2563EB] bg-[#EFF6FF]/70 dark:bg-[#172033] ring-1 ring-[#2563EB]/30'
                  : 'border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#0E1016]/60 hover:border-[#2563EB]/50'
              }`}
            >
              <TemplateMiniThumb
                primary={tpl.primaryColor}
                accent={tpl.accentColor}
                soft={tpl.softBgColor}
                coverStyle={tpl.coverStyle}
              />
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-start justify-between gap-1">
                  <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] leading-tight line-clamp-2">
                    {compact ? tpl.shortName : tpl.name}
                  </span>
                  {active && (
                    <span className="w-4 h-4 rounded-full bg-[#2563EB] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <Check className="w-2.5 h-2.5" />
                    </span>
                  )}
                </div>
                {!compact && (
                  <p className="text-[11px] leading-snug text-[#64748B] dark:text-[#94A3B8] line-clamp-2">
                    {tpl.description}
                  </p>
                )}
                {isRecommended && (
                  <span className="inline-flex items-center gap-1 pt-0.5 text-[10px] font-medium text-[#2563EB] dark:text-[#60A5FA]">
                    <Sparkles className="w-2.5 h-2.5" />
                    Recommended
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
