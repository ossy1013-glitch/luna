import { useRef } from 'react';
import {
  Download,
  FileText,
  LayoutTemplate,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type {
  DocumentFontFamily,
  DocumentPageSize,
  DocumentSpec,
  DocumentTemplateId,
} from '../../types/luna';
import {
  DOCUMENT_FONT_OPTIONS,
  DOCUMENT_TEMPLATES,
  getTemplateConfig,
} from '../../services/document/documentTemplates';

interface DocumentToolbarProps {
  docSpec: DocumentSpec;
  exportingFormat: 'pdf' | 'docx' | null;
  importing: boolean;
  regenerating: boolean;
  showTemplates: boolean;
  onToggleTemplates: () => void;
  onChangeSpec: (patch: Partial<DocumentSpec>) => void;
  onSelectTemplate: (id: DocumentTemplateId) => void;
  onImportDocx: (file: File) => void;
  onExport: (format: 'pdf' | 'docx') => void;
  onRegenerate?: () => void;
  canRegenerate?: boolean;
}

export function DocumentToolbar({
  docSpec,
  exportingFormat,
  importing,
  regenerating,
  showTemplates,
  onToggleTemplates,
  onChangeSpec,
  onSelectTemplate,
  onImportDocx,
  onExport,
  onRegenerate,
  canRegenerate,
}: DocumentToolbarProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const tpl = getTemplateConfig(docSpec.template);
  const pageSize: DocumentPageSize = docSpec.pageSize || tpl.defaultPageSize;
  const fontFamily: DocumentFontFamily = docSpec.fontFamily || tpl.defaultFontFamily;
  const fontSize = docSpec.fontSize || tpl.defaultFontSize;
  const includeCover = docSpec.includeCoverPage ?? tpl.includeCoverByDefault;
  const includeToc = docSpec.includeTableOfContents ?? tpl.includeTocByDefault;
  const showBorders = docSpec.showPageBorders ?? tpl.showPageBordersByDefault;
  const hideBrand = Boolean(docSpec.hideLunaBranding);

  return (
    <div className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1016]/80 p-3 space-y-2.5">
      {/* Row 1: Primary Layout Controls + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleTemplates}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              showTemplates
                ? 'border-[#2563EB] bg-[#EFF6FF] dark:bg-[#172033] text-[#1D4ED8] dark:text-[#93C5FD]'
                : 'border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#2563EB]/60'
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span>{tpl.shortName}</span>
          </button>

          <select
            aria-label="Quick template select"
            value={tpl.id}
            onChange={(e) => onSelectTemplate(e.target.value as DocumentTemplateId)}
            className="hidden sm:block px-2 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            {DOCUMENT_TEMPLATES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Page size"
            value={pageSize}
            onChange={(e) => onChangeSpec({ pageSize: e.target.value as DocumentPageSize })}
            className="px-2 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            <option value="A4">A4 (210×297 mm)</option>
            <option value="LETTER">US Letter (8.5×11 in)</option>
          </select>

          <select
            aria-label="Font family"
            value={fontFamily}
            onChange={(e) => onChangeSpec({ fontFamily: e.target.value as DocumentFontFamily })}
            className="px-2 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            {DOCUMENT_FONT_OPTIONS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id === 'sans' ? 'Sans' : f.id === 'serif' ? 'Serif' : 'Arabic'}
              </option>
            ))}
          </select>

          <select
            aria-label="Font size"
            value={String(fontSize)}
            onChange={(e) => onChangeSpec({ fontSize: Number(e.target.value) })}
            className="px-2 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
          >
            {[9, 9.5, 10, 10.5, 11, 11.5, 12, 13, 14].map((sz) => (
              <option key={sz} value={String(sz)}>
                {sz} pt
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onImportDocx(file);
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={importing}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-50 transition-colors"
          >
            {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>Import .DOCX</span>
          </button>

          {onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              disabled={regenerating || !canRegenerate}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] disabled:opacity-45 transition-colors"
            >
              {regenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Regenerate</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onExport('docx')}
            disabled={Boolean(exportingFormat)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2563EB] bg-white dark:bg-[#141720] text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#EFF6FF] dark:hover:bg-[#172033] text-xs font-semibold disabled:opacity-50 transition-colors"
          >
            {exportingFormat === 'docx' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5" />
            )}
            <span>Export Word</span>
          </button>

          <button
            type="button"
            onClick={() => onExport('pdf')}
            disabled={Boolean(exportingFormat)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 transition-colors"
          >
            {exportingFormat === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {/* Row 2: Document Structural Toggles */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-[#E2E8F0] dark:border-[#242938] text-xs text-[#475569] dark:text-[#CBD5E1]">
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={includeCover}
            onChange={(e) => onChangeSpec({ includeCoverPage: e.target.checked })}
            className="accent-[#2563EB]"
          />
          <span>Cover page</span>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={includeToc}
            onChange={(e) => onChangeSpec({ includeTableOfContents: e.target.checked })}
            className="accent-[#2563EB]"
          />
          <span>Table of contents</span>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={showBorders}
            onChange={(e) => onChangeSpec({ showPageBorders: e.target.checked })}
            className="accent-[#2563EB]"
          />
          <span>Page borders</span>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={docSpec.language === 'ar'}
            onChange={(e) =>
              onChangeSpec({
                language: e.target.checked ? 'ar' : 'en',
                fontFamily: e.target.checked ? 'arabic' : fontFamily === 'arabic' ? tpl.defaultFontFamily : fontFamily,
              })
            }
            className="accent-[#2563EB]"
          />
          <span>Arabic RTL layout</span>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="checkbox"
            checked={hideBrand}
            onChange={(e) => onChangeSpec({ hideLunaBranding: e.target.checked })}
            className="accent-[#2563EB]"
          />
          <span>Hide LUNA header & footer</span>
        </label>
      </div>
    </div>
  );
}
