import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { makeSafeId, saveArtifactRecord } from '../lib/firebase';
import { detectHideLunaBranding } from '../lib/exportHelper';
import {
  DEEPARENA_APP_URL,
  buildDeepArenaDocumentPrompt,
} from '../lib/docCodeBuilder';
import type {
  DocumentSpec,
  DocumentTemplateId,
  GeneratedArtifact,
  LanguageCode,
  SpreadsheetSpec,
} from '../types/luna';
import {
  exportDocument,
  exportSpreadsheet,
} from '../services/document/documentExporter';
import {
  getTemplateConfig,
  recommendTemplateForPrompt,
} from '../services/document/documentTemplates';
import { importDocxFile } from '../services/document/importDocument';
import { validateAndNormalizeDocument } from '../services/document/documentValidator';
import { TemplateSelector } from './document/TemplateSelector';
import { DocumentToolbar } from './document/DocumentToolbar';
import { DocumentEditor } from './document/DocumentEditor';
import { DocumentPreview } from './document/DocumentPreview';

interface DocumentStudioProps {
  uid: string | null;
  emailVerified: boolean;
  language: LanguageCode;
  artifacts: GeneratedArtifact[];
  initialDoc?: { format: 'pdf' | 'docx'; spec: DocumentSpec; key: number } | null;
}

export function DocumentStudio({
  uid,
  emailVerified,
  language,
  artifacts,
  initialDoc,
}: DocumentStudioProps) {
  const [format, setFormat] = useState<'pdf' | 'docx' | 'xlsx'>('pdf');
  const [prompt, setPrompt] = useState('');
  const [pageTarget, setPageTarget] = useState(6);
  const [selectedTemplate, setSelectedTemplate] = useState<DocumentTemplateId>('business-report');
  const [templateTouched, setTemplateTouched] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<'edit' | 'preview'>('preview');
  const [previewMode, setPreviewMode] = useState<'canvas' | 'pdf'>('canvas');

  const [autoDownload, setAutoDownload] = useState(true);
  const [useWebSearch, setUseWebSearch] = useState(true);
  const [hideLunaBranding, setHideLunaBranding] = useState(false);
  const [brandingTouchedManually, setBrandingTouchedManually] = useState(false);

  const [docSpec, setDocSpec] = useState<DocumentSpec | null>(null);
  const [sheetSpec, setSheetSpec] = useState<SpreadsheetSpec | null>(null);
  const [planning, setPlanning] = useState(false);
  const [buildStep, setBuildStep] = useState(0);
  const [importing, setImporting] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'docx' | 'xlsx' | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showDeepArenaPrompt, setShowDeepArenaPrompt] = useState(true);
  const [promptCopied, setPromptCopied] = useState(false);
  const topImportRef = useRef<HTMLInputElement | null>(null);

  const recommendedTemplate = prompt.trim()
    ? recommendTemplateForPrompt(prompt)
    : selectedTemplate;

  useEffect(() => {
    if (initialDoc) {
      setFormat(initialDoc.format);
      const normalized = validateAndNormalizeDocument({
        ...initialDoc.spec,
        template: initialDoc.spec.template || recommendedTemplate,
      });
      setDocSpec(normalized.document);
      setSelectedTemplate(normalized.document.template || 'business-report');
      setTemplateTouched(true);
      setHideLunaBranding(Boolean(normalized.document.hideLunaBranding));
      setSheetSpec(null);
      setWarnings(normalized.warnings);
      setWorkspaceTab('preview');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDoc?.key]);

  useEffect(() => {
    if (!brandingTouchedManually) {
      const detected = detectHideLunaBranding(prompt);
      if (detected !== hideLunaBranding) {
        setHideLunaBranding(detected);
      }
    }
  }, [prompt, brandingTouchedManually, hideLunaBranding]);

  useEffect(() => {
    if (!templateTouched && prompt.trim().length > 4) {
      const rec = recommendTemplateForPrompt(prompt);
      if (rec !== selectedTemplate) {
        setSelectedTemplate(rec);
      }
    }
  }, [prompt, templateTouched, selectedTemplate]);

  useEffect(() => {
    if (!planning) {
      setBuildStep(0);
      return;
    }
    setBuildStep(0);
    const id = window.setInterval(() => {
      setBuildStep((cur) => (cur < 3 ? cur + 1 : cur));
    }, 1800);
    return () => window.clearInterval(id);
  }, [planning]);

  const docHistory = artifacts.filter(
    (a) => a.type === 'pdf' || a.type === 'docx' || a.type === 'xlsx',
  );

  const handleApplyTemplate = (id: DocumentTemplateId) => {
    setTemplateTouched(true);
    setSelectedTemplate(id);
    const tpl = getTemplateConfig(id);
    if (docSpec) {
      setDocSpec({
        ...docSpec,
        template: id,
        fontFamily:
          docSpec.language === 'ar' ? 'arabic' : tpl.defaultFontFamily,
        fontSize: tpl.defaultFontSize,
        includeCoverPage: tpl.includeCoverByDefault,
        includeTableOfContents: tpl.includeTocByDefault,
        showPageBorders: tpl.showPageBordersByDefault,
      });
    }
    setShowTemplates(false);
  };

  const handlePatchDoc = (patch: Partial<DocumentSpec>) => {
    if (!docSpec) return;
    const next = { ...docSpec, ...patch };
    if (patch.hideLunaBranding !== undefined) {
      setBrandingTouchedManually(true);
      setHideLunaBranding(Boolean(patch.hideLunaBranding));
    }
    setDocSpec(next);
  };

  const handleExportDoc = async (
    targetFormat: 'pdf' | 'docx',
    specOverride?: DocumentSpec,
  ) => {
    const activeDoc = specOverride || docSpec;
    if (!activeDoc) return;
    setExportingFormat(targetFormat);
    setError('');
    setNotice('');
    try {
      const payload: DocumentSpec = {
        ...activeDoc,
        template: activeDoc.template || selectedTemplate,
        hideLunaBranding: Boolean(activeDoc.hideLunaBranding ?? hideLunaBranding),
        ...(targetFormat === 'pdf' ? { sources: undefined } : {}),
      };
      const result = await exportDocument(targetFormat, payload);
      setWarnings(result.warnings);
      setNotice(
        `Exported ${result.fileName} (${Math.max(1, Math.round(result.sizeBytes / 1024))} KB)`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleExportXlsx = async (sheetOverride?: SpreadsheetSpec) => {
    const activeSheet = sheetOverride || sheetSpec;
    if (!activeSheet) return;
    setExportingFormat('xlsx');
    setError('');
    setNotice('');
    try {
      const result = await exportSpreadsheet(activeSheet);
      setNotice(
        `Exported ${result.fileName} (${Math.max(1, Math.round(result.sizeBytes / 1024))} KB)`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel export failed.');
    } finally {
      setExportingFormat(null);
    }
  };

  const handleImportDocx = async (file: File) => {
    setImporting(true);
    setError('');
    setNotice('');
    try {
      const imported = await importDocxFile(file);
      const normalized = validateAndNormalizeDocument(imported);
      if (!normalized.valid) {
        throw new Error(normalized.errors.join(' '));
      }
      setFormat('docx');
      setDocSpec(normalized.document);
      setSheetSpec(null);
      setSelectedTemplate(normalized.document.template || 'business-report');
      setTemplateTouched(true);
      setWarnings(normalized.warnings);
      setWorkspaceTab('edit');
      setNotice(
        `Imported "${file.name}" (${normalized.document.sections.length} section${normalized.document.sections.length === 1 ? '' : 's'})`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import Word document.');
    } finally {
      setImporting(false);
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || planning) return;
    setError('');
    setNotice('');
    setWarnings([]);
    setPlanning(true);
    const shouldHideBrand = hideLunaBranding || detectHideLunaBranding(prompt);
    const chosenTemplate = templateTouched ? selectedTemplate : recommendTemplateForPrompt(prompt);
    const tpl = getTemplateConfig(chosenTemplate);
    try {
      const res = await fetch('/api/documents/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          format,
          language,
          pageTarget,
          useWebSearch,
          hideLunaBranding: shouldHideBrand,
          template: chosenTemplate,
          pageSize: tpl.defaultPageSize,
          fontFamily: tpl.defaultFontFamily,
          fontSize: tpl.defaultFontSize,
        }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) throw new Error((data.error as string) || 'Failed to generate document plan.');

      if (format === 'xlsx') {
        const sheet = data.spreadsheet as SpreadsheetSpec;
        setSheetSpec(sheet);
        setDocSpec(null);
        if (autoDownload) {
          await handleExportXlsx(sheet);
        }
      } else {
        const rawDoc = data.document as DocumentSpec;
        const docWithMeta: DocumentSpec = {
          ...rawDoc,
          template: rawDoc.template || chosenTemplate,
          pageSize: rawDoc.pageSize || tpl.defaultPageSize,
          fontFamily:
            rawDoc.language === 'ar'
              ? 'arabic'
              : rawDoc.fontFamily || tpl.defaultFontFamily,
          fontSize: rawDoc.fontSize || tpl.defaultFontSize,
          includeCoverPage: rawDoc.includeCoverPage ?? tpl.includeCoverByDefault,
          includeTableOfContents:
            rawDoc.includeTableOfContents ?? tpl.includeTocByDefault,
          showPageBorders: rawDoc.showPageBorders ?? tpl.showPageBordersByDefault,
          hideLunaBranding: shouldHideBrand || Boolean(rawDoc.hideLunaBranding),
          ...(format === 'pdf' ? { sources: undefined } : {}),
        };
        const validated = validateAndNormalizeDocument(docWithMeta);
        if (!validated.valid) {
          throw new Error(validated.errors.join(' '));
        }

        setSelectedTemplate(validated.document.template || chosenTemplate);
        setHideLunaBranding(Boolean(validated.document.hideLunaBranding));
        setDocSpec(validated.document);
        setSheetSpec(null);
        setWarnings(validated.warnings);
        setWorkspaceTab('preview');
        setPreviewMode('canvas');
        setShowDeepArenaPrompt(false);

        if (autoDownload) {
          await handleExportDoc(format, validated.document);
        }
      }

      if (uid && emailVerified) {
        const title =
          ((data.document as DocumentSpec | undefined)?.title ||
            (data.spreadsheet as SpreadsheetSpec | undefined)?.title ||
            prompt.slice(0, 80)) as string;
        await saveArtifactRecord(
          {
            id: makeSafeId('doc'),
            type: format,
            title,
            summary: (
              (data.document as DocumentSpec | undefined)?.executiveSummary ||
              `${format.toUpperCase()} document generated`
            ).slice(0, 400),
            metadata:
              format === 'xlsx'
                ? { spreadsheet: data.spreadsheet }
                : { document: data.document },
          },
          uid,
        ).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setPlanning(false);
    }
  };

  const activeTemplateCfg = getTemplateConfig(docSpec?.template || selectedTemplate);
  const deepArenaPrompt = buildDeepArenaDocumentPrompt({
    prompt,
    format,
    templateName: activeTemplateCfg.name,
    templateId: activeTemplateCfg.id,
    pageTarget,
    language,
    useWebSearch,
    hideLunaBranding: hideLunaBranding || detectHideLunaBranding(prompt),
    document: format === 'xlsx' ? null : docSpec,
  });

  const handleCopyDeepArenaPrompt = async () => {
    if (!deepArenaPrompt.trim()) return;
    await navigator.clipboard.writeText(deepArenaPrompt);
    setPromptCopied(true);
    window.setTimeout(() => setPromptCopied(false), 1800);
  };

  const buildSteps = [
    useWebSearch ? 'Researching topic & gathering facts' : 'Structuring document outline',
    format === 'xlsx' ? 'Designing sheets, columns & formulas' : 'Drafting sections, bullets & tables',
    format === 'xlsx' ? 'Validating numerical rows' : `Applying ${activeTemplateCfg.shortName} layout & typography`,
    `Preparing ready-to-export .${format.toUpperCase()}`,
  ];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#F8FAFC] dark:bg-[#0E1016]">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Studio Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
              Document Studio · DeepArena
            </h1>
            <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
              Build ready-to-export DeepArena prompts and generate editable Word (.docx), print-ready PDF, and Excel (.xlsx) files.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={DEEPARENA_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Open DeepArena</span>
            </a>
            <input
              ref={topImportRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void handleImportDocx(file);
              }}
            />
            <button
              type="button"
              onClick={() => topImportRef.current?.click()}
              disabled={importing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#2563EB] hover:text-[#2563EB] transition-colors disabled:opacity-50"
            >
              {importing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
              <span>Import .DOCX</span>
            </button>
          </div>
        </div>

        {/* DeepArena Mode Banner */}
        <div className="rounded-xl border border-[#2563EB]/25 bg-[#2563EB]/5 px-4 py-3 text-xs text-[#334155] dark:text-[#CBD5E1] flex flex-wrap items-center justify-between gap-3">
          <span>
            Engine set to <strong>DeepArena</strong>. Because DeepArena does not offer a public developer API, you can copy the prepared DeepArena prompt below to run directly on deeparena.ai, or generate and export your editable file right inside this workspace.
          </span>
          <button
            type="button"
            onClick={() => void handleCopyDeepArenaPrompt()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2563EB]/30 bg-white dark:bg-[#141720] text-[#2563EB] dark:text-[#93C5FD] font-medium hover:border-[#2563EB] transition-colors shrink-0"
          >
            {promptCopied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{promptCopied ? 'Prompt Copied' : 'Copy DeepArena Prompt'}</span>
          </button>
        </div>

        {/* Prompt Composer Card */}
        <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] dark:bg-[#1C202B] rounded-xl border border-[#E2E8F0]/70 dark:border-[#2A3042]">
              {(
                [
                  { id: 'pdf', label: 'PDF Report' },
                  { id: 'docx', label: 'Word (.docx)' },
                  { id: 'xlsx', label: 'Excel (.xlsx)' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFormat(item.id)}
                  className={`px-3.5 py-1.5 rounded-[10px] text-xs font-medium transition-colors duration-150 ${
                    format === item.id
                      ? 'bg-[#2563EB] text-white shadow-2xs'
                      : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {format !== 'xlsx' && (
              <div className="flex flex-wrap items-center gap-3 text-xs text-[#64748B] dark:text-[#94A3B8]">
                <button
                  type="button"
                  onClick={() => setShowTemplates((v) => !v)}
                  className="px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#0E1016] text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#2563EB] transition-colors"
                >
                  Template: <span className="font-semibold text-[#2563EB]">{activeTemplateCfg.shortName}</span>
                </button>
                <div className="flex items-center gap-1.5">
                  <span>Depth:</span>
                  <select
                    value={pageTarget}
                    onChange={(e) => setPageTarget(Number(e.target.value))}
                    className="px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#0E1016] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
                  >
                    <option value={4}>Concise (3–5 pages)</option>
                    <option value={7}>Standard (6–10 pages)</option>
                    <option value={12}>Comprehensive (12–18 pages)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          {/* Expandable 10-Template Picker */}
          {format !== 'xlsx' && showTemplates && (
            <div className="pt-1 pb-2 border-b border-[#E2E8F0] dark:border-[#242938]">
              <TemplateSelector
                selectedId={docSpec?.template || selectedTemplate}
                recommendedId={recommendedTemplate}
                onSelect={handleApplyTemplate}
                onClose={() => setShowTemplates(false)}
              />
            </div>
          )}

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={
              format === 'xlsx'
                ? 'e.g. Create a 2026 SaaS financial model with monthly revenue, CAC, churn, and department expenses across 3 sheets.'
                : 'e.g. Write a structured business report on renewable energy grid storage, or an academic assignment, research paper, or Arabic CV...'
            }
            className="w-full p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#2563EB] transition-colors duration-150"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                'Renewable energy 2030 business report',
                'Academic essay on climate adaptation',
                'Software engineer professional CV',
                'تقرير احترافي عن الطاقة المتجددة',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setTemplateTouched(false);
                    setPrompt(preset);
                  }}
                  className="px-2.5 py-1 rounded-[10px] border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#0E1016] text-xs text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] hover:border-[#2563EB]/50 transition-colors duration-150"
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {format !== 'xlsx' && (
                <label className="inline-flex items-center gap-1.5 text-xs text-[#475569] dark:text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideLunaBranding}
                    onChange={(e) => {
                      setBrandingTouchedManually(true);
                      setHideLunaBranding(e.target.checked);
                      if (docSpec) setDocSpec({ ...docSpec, hideLunaBranding: e.target.checked });
                    }}
                    className="accent-[#2563EB]"
                  />
                  <span>Hide LUNA header</span>
                </label>
              )}

              <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWebSearch}
                  onChange={(e) => setUseWebSearch(e.target.checked)}
                  className="accent-[#2563EB]"
                />
                <span>{format === 'pdf' ? 'Web research & photos (no links)' : 'Web research & photos'}</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-[#64748B] dark:text-[#94A3B8] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoDownload}
                  onChange={(e) => setAutoDownload(e.target.checked)}
                  className="accent-[#2563EB]"
                />
                <span>Auto download</span>
              </label>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={planning || !prompt.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs sm:text-sm font-medium transition-colors duration-150 disabled:opacity-45"
              >
                {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>
                  {planning
                    ? useWebSearch
                      ? 'Researching & Building...'
                      : 'Generating...'
                    : autoDownload
                      ? `Generate .${format.toUpperCase()}`
                      : 'Generate Document'}
                </span>
              </button>
            </div>
          </div>

          {/* Prepared DeepArena Prompt (No paste-back instructions) */}
          <div className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1016] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#E2E8F0] dark:border-[#242938]">
              <button
                type="button"
                onClick={() => setShowDeepArenaPrompt((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] hover:text-[#2563EB] transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
                <span>DeepArena Prompt (Returns ready-to-export .{format.toUpperCase()})</span>
                {showDeepArenaPrompt ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#64748B]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#64748B]" />
                )}
              </button>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyDeepArenaPrompt()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-[11px] font-medium transition-colors"
                >
                  {promptCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{promptCopied ? 'Copied' : 'Copy Prompt'}</span>
                </button>
                <a
                  href={DEEPARENA_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-[11px] font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:border-[#2563EB] transition-colors"
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>Open DeepArena</span>
                </a>
              </div>
            </div>
            {showDeepArenaPrompt && (
              <div className="p-3">
                <textarea
                  readOnly
                  dir="auto"
                  value={deepArenaPrompt}
                  rows={6}
                  className="w-full p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-xs font-mono text-[#334155] dark:text-[#CBD5E1] focus:outline-none"
                />
              </div>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2 text-xs text-red-600 dark:text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && !error && (
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5 space-y-0.5">
              {warnings.slice(0, 4).map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}
        </div>

        {/* DeepArena Document Workspace Building Progress */}
        {planning && (
          <div className="rounded-2xl border border-[#2563EB]/30 bg-white dark:bg-[#141720] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E2E8F0] dark:border-[#242938]">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#2563EB]/15 text-[#2563EB] flex items-center justify-center">
                  <Loader2 className="w-4 h-4 animate-spin" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                    Building your .{format.toUpperCase()} document
                  </div>
                  <div className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                    DeepArena workspace · {format === 'xlsx' ? 'Multi-sheet workbook' : `${activeTemplateCfg.name} template`}
                  </div>
                </div>
              </div>
              <span className="text-xs font-medium text-[#2563EB] tabular-nums">
                Step {Math.min(buildStep + 1, buildSteps.length)} / {buildSteps.length}
              </span>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#E2E8F0] dark:bg-[#1E2433] overflow-hidden">
              <div
                className="h-full bg-[#2563EB] rounded-full transition-all duration-500"
                style={{ width: `${((buildStep + 1) / buildSteps.length) * 100}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {buildSteps.map((label, idx) => {
                const done = idx < buildStep;
                const active = idx === buildStep;
                return (
                  <div
                    key={label}
                    className={`rounded-xl border p-3 text-xs flex items-center gap-2.5 transition-colors ${
                      done
                        ? 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                        : active
                          ? 'border-[#2563EB]/40 bg-[#2563EB]/5 text-[#0F172A] dark:text-[#F1F5F9] font-medium'
                          : 'border-[#E2E8F0] dark:border-[#242938] text-[#94A3B8]'
                    }`}
                  >
                    {done ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                    ) : active ? (
                      <Loader2 className="w-4 h-4 shrink-0 animate-spin text-[#2563EB]" />
                    ) : (
                      <div className="w-4 h-4 rounded-full border border-current/40 shrink-0" />
                    )}
                    <span className="leading-snug">{label}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Empty State */}
        {!planning && !docSpec && !sheetSpec && docHistory.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#2A3042] bg-white/60 dark:bg-[#141720]/50 px-6 py-8 space-y-6">
            <div className="text-center space-y-1.5">
              <FileText className="w-6 h-6 mx-auto text-[#2563EB] opacity-85" />
              <div className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                Pick a template or describe your document
              </div>
              <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-lg mx-auto">
                Build real editable Word files (.docx) and print-ready PDFs with embedded fonts, repeating tables, topic-matched photos, TOC, headers/footers, and Arabic RTL layout.
              </p>
            </div>
            <TemplateSelector
              compact
              selectedId={selectedTemplate}
              recommendedId={recommendedTemplate}
              onSelect={(id) => {
                setTemplateTouched(true);
                setSelectedTemplate(id);
              }}
            />
          </div>
        )}

        {/* Active Document Workspace (Toolbar + Editor / Preview) */}
        {docSpec && (
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] overflow-hidden shadow-sm">
            <div
              className="h-1.5 w-full"
              style={{ backgroundColor: `#${activeTemplateCfg.accentColor}` }}
            />

            <div className="p-4 sm:p-6 space-y-4">
              <DocumentToolbar
                docSpec={docSpec}
                exportingFormat={
                  exportingFormat === 'pdf' || exportingFormat === 'docx'
                    ? exportingFormat
                    : null
                }
                importing={importing}
                regenerating={planning}
                showTemplates={showTemplates}
                onToggleTemplates={() => setShowTemplates((v) => !v)}
                onChangeSpec={handlePatchDoc}
                onSelectTemplate={handleApplyTemplate}
                onImportDocx={(file) => void handleImportDocx(file)}
                onExport={(fmt) => void handleExportDoc(fmt)}
                onRegenerate={prompt.trim() ? () => void handleGenerate() : undefined}
                canRegenerate={Boolean(prompt.trim())}
              />

              {/* Mode Tabs: Edit / Preview */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#1C202B] border border-[#E2E8F0] dark:border-[#2A3042]">
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('preview')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      workspaceTab === 'preview'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('edit')}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                      workspaceTab === 'edit'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Content</span>
                  </button>
                </div>

                {!docSpec.hideLunaBranding && (
                  <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    DeepArena prompt ready · {docSpec.sections.length} section{docSpec.sections.length === 1 ? '' : 's'} built in studio
                  </span>
                )}
              </div>

              {workspaceTab === 'edit' ? (
                <DocumentEditor
                  docSpec={docSpec}
                  onChange={setDocSpec}
                  onError={setError}
                />
              ) : (
                <DocumentPreview
                  docSpec={docSpec}
                  activeTab={previewMode}
                  onTabChange={setPreviewMode}
                />
              )}
            </div>
          </div>
        )}

        {/* Live Spreadsheet Preview */}
        {sheetSpec && (
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E2E8F0] dark:border-[#242938]">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                  {sheetSpec.title}
                </h2>
                <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
                  {(sheetSpec.sheets || []).length} worksheet(s) · Includes automatic Excel SUM & AVERAGE formulas
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleExportXlsx()}
                disabled={Boolean(exportingFormat)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 transition-colors duration-150"
              >
                {exportingFormat === 'xlsx' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                )}
                <span>Download .XLSX</span>
              </button>
            </div>

            {(sheetSpec.sheets || []).map((sheet, si) => (
              <div key={si} className="space-y-2">
                <div className="text-xs font-semibold text-[#2563EB]">
                  Sheet: {sheet.name}
                </div>
                <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] dark:border-[#242938]">
                  <table className="w-full text-xs">
                    <thead className="bg-[#EFF6FF] dark:bg-[#172033] text-[#1E3A8A] dark:text-[#93C5FD]">
                      <tr>
                        {(sheet.columns || []).map((col, ci) => (
                          <th key={ci} className="px-3 py-2 text-start font-semibold whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(sheet.rows || []).map((row, ri) => (
                        <tr
                          key={ri}
                          className={`border-t border-[#E2E8F0] dark:border-[#242938] ${
                            ri % 2 === 1 ? 'bg-[#F8FAFC] dark:bg-[#141720]/70' : ''
                          }`}
                        >
                          {(Array.isArray(row) ? row : []).map((val, ci) => (
                            <td key={ci} className="px-3 py-2 tabular-nums whitespace-nowrap">
                              {val}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Artifact History */}
        {docHistory.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#64748B] dark:text-[#94A3B8]">
              Recent Documents
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {docHistory.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setError('');
                    setNotice('');
                    if (item.type === 'xlsx' && item.metadata.spreadsheet) {
                      const rawSheet = item.metadata.spreadsheet as SpreadsheetSpec;
                      setFormat('xlsx');
                      setSheetSpec({
                        ...rawSheet,
                        sheets: (rawSheet.sheets || []).map((s) => ({
                          ...s,
                          rows: (s.rows || []).map((r) =>
                            Array.isArray(r)
                              ? r
                              : (r as unknown as { cells?: Array<string | number> }).cells || [],
                          ),
                        })),
                      });
                      setDocSpec(null);
                    } else if (item.metadata.document) {
                      const rawDoc = item.metadata.document as DocumentSpec;
                      const normalized = validateAndNormalizeDocument({
                        ...rawDoc,
                        sections: (rawDoc.sections || []).map((sec) => ({
                          ...sec,
                          table: sec.table
                            ? {
                                ...sec.table,
                                headers: sec.table.headers || [],
                                rows: (sec.table.rows || []).map((r) =>
                                  Array.isArray(r)
                                    ? r
                                    : (r as unknown as { cells?: string[] }).cells || [],
                                ),
                              }
                            : undefined,
                        })),
                      });
                      setFormat(item.type as 'pdf' | 'docx');
                      setHideLunaBranding(Boolean(normalized.document.hideLunaBranding));
                      setSelectedTemplate(normalized.document.template || 'business-report');
                      setDocSpec(normalized.document);
                      setWarnings(normalized.warnings);
                      setSheetSpec(null);
                      setWorkspaceTab('preview');
                    }
                  }}
                  className="text-start p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] hover:border-[#2563EB] transition-colors duration-150"
                >
                  <div className="text-xs uppercase font-semibold text-[#2563EB]">
                    {item.type}
                  </div>
                  <div className="mt-1 text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9] truncate">
                    {item.title}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
