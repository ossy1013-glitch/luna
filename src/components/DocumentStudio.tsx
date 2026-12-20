import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, ImagePlus, Loader2, X } from 'lucide-react';
import { makeSafeId, saveArtifactRecord } from '../lib/firebase';
import { getLunaModelInfo } from '../lib/models';
import { detectHideLunaBranding, triggerBlobDownload } from '../lib/exportHelper';
import type { DocumentSpec, GeneratedArtifact, LanguageCode, SpreadsheetSpec } from '../types/luna';

interface DocumentStudioProps {
  uid: string | null;
  emailVerified: boolean;
  language: LanguageCode;
  artifacts: GeneratedArtifact[];
  initialDoc?: { format: 'pdf' | 'docx'; spec: DocumentSpec; key: number } | null;
}

async function compressImageToDataUrl(file: File, maxWidth = 1280): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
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
  const [autoDownload, setAutoDownload] = useState(true);
  const [useWebSearch, setUseWebSearch] = useState(true);
  const [hideLunaBranding, setHideLunaBranding] = useState(false);
  const [brandingTouchedManually, setBrandingTouchedManually] = useState(false);
  const [docSpec, setDocSpec] = useState<DocumentSpec | null>(null);
  const [docModelUsed, setDocModelUsed] = useState<string>('');
  const [sheetSpec, setSheetSpec] = useState<SpreadsheetSpec | null>(null);
  const [planning, setPlanning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const sectionFileRefs = useRef<Record<number, HTMLInputElement | null>>({});

  useEffect(() => {
    if (initialDoc) {
      setFormat(initialDoc.format);
      setDocSpec(initialDoc.spec);
      setHideLunaBranding(Boolean(initialDoc.spec.hideLunaBranding));
      setSheetSpec(null);
    }
  }, [initialDoc?.key]);

  useEffect(() => {
    if (!brandingTouchedManually) {
      const detected = detectHideLunaBranding(prompt);
      if (detected !== hideLunaBranding) {
        setHideLunaBranding(detected);
      }
    }
  }, [prompt, brandingTouchedManually, hideLunaBranding]);

  const docHistory = artifacts.filter((a) => a.type === 'pdf' || a.type === 'docx' || a.type === 'xlsx');

  const downloadSpec = async (
    targetFormat: 'pdf' | 'docx' | 'xlsx',
    docToExport: DocumentSpec | null,
    sheetToExport: SpreadsheetSpec | null,
  ) => {
    setExporting(true);
    setError('');
    try {
      const payloadDoc =
        docToExport && targetFormat !== 'xlsx'
          ? {
              ...docToExport,
              hideLunaBranding: Boolean(docToExport.hideLunaBranding ?? hideLunaBranding),
              ...(targetFormat === 'pdf' ? { sources: undefined } : {}),
            }
          : docToExport;

      const res = await fetch('/api/documents/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: targetFormat,
          document: payloadDoc,
          spreadsheet: sheetToExport,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(data.error || 'Export failed.');
      }
      const blob = await res.blob();
      const slug = (docToExport?.title || sheetToExport?.title || 'document')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 44);
      triggerBlobDownload(blob, `${slug || 'document'}.${targetFormat}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export error.');
    } finally {
      setExporting(false);
    }
  };

  const handleToggleHideBranding = (checked: boolean) => {
    setBrandingTouchedManually(true);
    setHideLunaBranding(checked);
    if (docSpec) {
      setDocSpec({ ...docSpec, hideLunaBranding: checked });
    }
  };

  const handleSectionImageUpload = async (idx: number, file: File | undefined) => {
    if (!file || !docSpec) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      setError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    try {
      setError('');
      const dataUrl = await compressImageToDataUrl(file);
      const next = [...(docSpec.sections || [])];
      const sec = next[idx];
      next[idx] = {
        ...sec,
        image: {
          dataUrl,
          caption: sec.image?.caption || sec.heading || docSpec.title,
        },
      };
      setDocSpec({ ...docSpec, sections: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || planning) return;
    setError('');
    setPlanning(true);
    const shouldHideBrand = hideLunaBranding || detectHideLunaBranding(prompt);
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
        }),
      });
      const data = await res.json().catch(() => ({} as Record<string, unknown>));
      if (!res.ok) throw new Error((data.error as string) || 'Failed to generate document plan.');

      if (format === 'xlsx') {
        const sheet = data.spreadsheet as SpreadsheetSpec;
        setSheetSpec(sheet);
        setDocSpec(null);
        if (autoDownload) {
          await downloadSpec('xlsx', null, sheet);
        }
      } else {
        const doc = data.document as DocumentSpec;
        doc.hideLunaBranding = shouldHideBrand || Boolean(doc.hideLunaBranding);
        if (format === 'pdf') {
          delete doc.sources;
        }
        setHideLunaBranding(Boolean(doc.hideLunaBranding));
        setDocSpec(doc);
        setDocModelUsed(typeof data.modelUsed === 'string' ? data.modelUsed : '');
        setSheetSpec(null);
        if (autoDownload) {
          await downloadSpec(format, doc, null);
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
            metadata: format === 'xlsx' ? { spreadsheet: data.spreadsheet } : { document: data.document },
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

  const handleDownload = async () => {
    await downloadSpec(format, docSpec, sheetSpec);
  };

  const isBrandHidden = Boolean(docSpec ? docSpec.hideLunaBranding : hideLunaBranding);

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#F8FAFC] dark:bg-[#0E1016]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F1F5F9]">
            Document Studio
          </h1>
          <p className="mt-1 text-sm text-[#64748B] dark:text-[#94A3B8]">
            Create clean editorial PDF reports, editable Word documents with real photos, and Excel workbooks with formulas.
          </p>
        </div>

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
              <div className="flex items-center gap-2 text-xs text-[#64748B] dark:text-[#94A3B8]">
                <span>Depth:</span>
                <select
                  value={pageTarget}
                  onChange={(e) => setPageTarget(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-[10px] border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#0E1016] text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
                >
                  <option value={5}>Concise (4–6 pages)</option>
                  <option value={8}>Standard (8–12 pages)</option>
                  <option value={14}>Comprehensive (15–20 pages)</option>
                </select>
              </div>
            )}
          </div>

          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder={
              format === 'xlsx'
                ? 'e.g. Create a 2026 SaaS financial model with monthly revenue, CAC, churn, and department expenses across 3 sheets.'
                : 'e.g. Create a report about renewable energy grid storage technologies, economics, and 2030 forecast without LUNA header.'
            }
            className="w-full p-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#64748B] focus:outline-none focus:border-[#2563EB] transition-colors duration-150"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[
                'Renewable energy 2030 report',
                'Enterprise AI adoption proposal',
                'Quarterly SaaS financial model',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPrompt(preset)}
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
                    onChange={(e) => handleToggleHideBranding(e.target.checked)}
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
                      : 'Generate Preview'}
                </span>
              </button>
            </div>
          </div>

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </div>
          )}
        </div>

        {/* Skeleton Loading State */}
        {planning && (
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-6 space-y-4">
            <div className="h-1.5 w-full rounded-full bg-[#2563EB]/25 luna-skeleton" />
            <div className="flex items-center justify-between pb-4 border-b border-[#E2E8F0] dark:border-[#242938]">
              <div className="space-y-2">
                <div className="w-64 h-6 rounded-lg bg-[#E2E8F0] dark:bg-[#1E2433] luna-skeleton" />
                <div className="w-40 h-3.5 rounded-md bg-[#E2E8F0]/70 dark:bg-[#1E2433]/70 luna-skeleton" />
              </div>
              <div className="w-32 h-9 rounded-xl bg-[#2563EB]/20 luna-skeleton" />
            </div>
            <div className="space-y-3">
              <div className="h-24 rounded-xl bg-[#EFF6FF] dark:bg-[#1C202B] luna-skeleton" />
              <div className="h-36 rounded-xl bg-[#F8FAFC] dark:bg-[#1C202B]/70 luna-skeleton" />
            </div>
          </div>
        )}

        {/* Empty State */}
        {!planning && !docSpec && !sheetSpec && docHistory.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#CBD5E1] dark:border-[#2A3042] bg-white/60 dark:bg-[#141720]/50 px-6 py-10 text-center space-y-1.5">
            <FileText className="w-6 h-6 mx-auto text-[#2563EB] opacity-85" />
            <div className="text-sm font-medium text-[#0F172A] dark:text-[#F1F5F9]">
              No document generated yet
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] max-w-md mx-auto">
              Choose PDF, Word, or Excel above. Real topic-matched photos are automatically embedded into both PDF and Word files, and you can hide the top LUNA header anytime.
            </p>
          </div>
        )}

        {/* Clean Editorial Live Preview (Gemini / ChatGPT Canvas Style) */}
        {docSpec && (
          <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] overflow-hidden shadow-sm">
            <div className="h-1.5 w-full bg-[#2563EB]" />

            <div className="p-6 sm:p-8 space-y-6">
              {/* Header Bar */}
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E2E8F0] dark:border-[#242938]">
                <div className="flex-1 min-w-[240px] space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tracking-wider uppercase text-[#2563EB]">
                    {!isBrandHidden && (
                      <>
                        <span className="text-[#1E3A8A] dark:text-[#93C5FD]">LUNA AI</span>
                        <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
                      </>
                    )}
                    <span>{docSpec.docType || 'Report'}</span>
                  </div>
                  <input
                    type="text"
                    value={docSpec.title}
                    onChange={(e) => setDocSpec({ ...docSpec, title: e.target.value })}
                    className="w-full font-display text-2xl font-bold tracking-tight bg-transparent text-[#0F172A] dark:text-[#F8FAFC] focus:outline-none focus:border-b focus:border-[#2563EB]"
                  />
                  {docSpec.subtitle && (
                    <input
                      type="text"
                      value={docSpec.subtitle}
                      onChange={(e) => setDocSpec({ ...docSpec, subtitle: e.target.value })}
                      className="w-full text-sm bg-transparent text-[#475569] dark:text-[#94A3B8] focus:outline-none focus:border-b focus:border-[#2563EB]"
                    />
                  )}
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {docModelUsed && !isBrandHidden && (
                      <span className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                        Drafted with {getLunaModelInfo(docModelUsed).engineName}
                      </span>
                    )}
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isBrandHidden}
                        onChange={(e) => handleToggleHideBranding(e.target.checked)}
                        className="accent-[#2563EB]"
                      />
                      <span>Remove LUNA header & footer</span>
                    </label>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={exporting}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 transition-colors duration-150 shrink-0"
                >
                  {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>Download .{format.toUpperCase()}</span>
                </button>
              </div>

              {/* Executive Summary Callout Card */}
              {docSpec.executiveSummary && (
                <div className="rounded-xl bg-[#EFF6FF] dark:bg-[#172033] border border-[#DBEAFE] dark:border-[#263554] border-s-4 border-s-[#2563EB] p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-[#1E3A8A] dark:text-[#93C5FD]">
                    Executive Summary
                  </div>
                  <textarea
                    value={docSpec.executiveSummary}
                    onChange={(e) => setDocSpec({ ...docSpec, executiveSummary: e.target.value })}
                    rows={3}
                    className="w-full bg-transparent text-sm leading-relaxed text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none resize-y"
                  />
                </div>
              )}

              {/* Sections */}
              <div className="space-y-6">
                {(docSpec.sections || []).map((sec, idx) => {
                  const previewSrc = sec.image?.dataUrl || sec.image?.thumbnailUrl || sec.image?.imageUrl;
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] p-5 space-y-3 bg-white dark:bg-[#0E1016]/40"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] font-bold tracking-wider uppercase text-[#2563EB]">
                            Section {String(idx + 1).padStart(2, '0')}
                          </div>
                          <input
                            type="text"
                            value={sec.heading || ''}
                            onChange={(e) => {
                              const next = [...(docSpec.sections || [])];
                              next[idx] = { ...sec, heading: e.target.value };
                              setDocSpec({ ...docSpec, sections: next });
                            }}
                            className="w-full font-display text-lg font-semibold bg-transparent text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none"
                          />
                        </div>

                        <div className="shrink-0">
                          <input
                            ref={(el) => {
                              sectionFileRefs.current[idx] = el;
                            }}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              void handleSectionImageUpload(idx, file);
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => sectionFileRefs.current[idx]?.click()}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] font-medium text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] transition-colors"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                            <span>{previewSrc ? 'Replace Photo' : 'Add Photo'}</span>
                          </button>
                        </div>
                      </div>

                      <textarea
                        value={sec.body || ''}
                        onChange={(e) => {
                          const next = [...(docSpec.sections || [])];
                          next[idx] = { ...sec, body: e.target.value };
                          setDocSpec({ ...docSpec, sections: next });
                        }}
                        rows={3}
                        className="w-full bg-transparent text-sm leading-relaxed text-[#334155] dark:text-[#CBD5E1] focus:outline-none resize-y"
                      />

                      {Array.isArray(sec.bullets) && sec.bullets.length > 0 && (
                        <ul className="list-disc ps-5 space-y-1 text-xs sm:text-[13px] text-[#334155] dark:text-[#CBD5E1]">
                          {sec.bullets.map((b, bi) => (
                            <li key={bi} className="break-words">
                              {b}
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* Real Image Preview for BOTH PDF and Word (.docx) */}
                      {previewSrc && (
                        <figure className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#141720] p-2.5 space-y-2 relative group max-w-lg">
                          <button
                            type="button"
                            title="Remove photo"
                            onClick={() => {
                              const next = [...(docSpec.sections || [])];
                              next[idx] = { ...sec, image: undefined };
                              setDocSpec({ ...docSpec, sections: next });
                            }}
                            className="absolute top-3.5 right-3.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center opacity-85 hover:opacity-100"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <img
                            src={previewSrc}
                            alt={sec.image?.caption || sec.heading}
                            onError={(e) => {
                              const el = e.currentTarget;
                              if (sec.image?.imageUrl && el.src !== sec.image.imageUrl) {
                                el.src = sec.image.imageUrl;
                              } else {
                                el.style.display = 'none';
                              }
                            }}
                            className="w-full max-h-60 object-cover rounded-lg"
                          />
                          <input
                            type="text"
                            value={sec.image?.caption || ''}
                            placeholder="Photo caption..."
                            onChange={(e) => {
                              const next = [...(docSpec.sections || [])];
                              next[idx] = {
                                ...sec,
                                image: { ...(sec.image || {}), caption: e.target.value },
                              };
                              setDocSpec({ ...docSpec, sections: next });
                            }}
                            className="w-full text-center text-xs italic text-[#64748B] dark:text-[#94A3B8] bg-transparent focus:outline-none focus:text-[#0F172A] dark:focus:text-[#F1F5F9]"
                          />
                        </figure>
                      )}

                      {sec.table && (sec.table.headers || []).length > 0 && (
                        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] dark:border-[#242938]">
                          <table className="w-full text-xs">
                            <thead className="bg-[#EFF6FF] dark:bg-[#172033] text-[#1E3A8A] dark:text-[#93C5FD] border-b border-[#2563EB]/40">
                              <tr>
                                {(sec.table.headers || []).map((h, hi) => (
                                  <th key={hi} className="px-3 py-2.5 text-start font-semibold">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {(sec.table.rows || []).map((row, ri) => (
                                <tr
                                  key={ri}
                                  className={`border-t border-[#E2E8F0] dark:border-[#242938] ${
                                    ri % 2 === 1 ? 'bg-[#F8FAFC] dark:bg-[#141720]/70' : ''
                                  }`}
                                >
                                  {(Array.isArray(row) ? row : []).map((cell, ci) => (
                                    <td key={ci} className="px-3 py-2 tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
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
                onClick={handleDownload}
                disabled={exporting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-semibold disabled:opacity-50 transition-colors duration-150"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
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
                    if (item.type === 'xlsx' && item.metadata.spreadsheet) {
                      const rawSheet = item.metadata.spreadsheet as SpreadsheetSpec;
                      setFormat('xlsx');
                      setSheetSpec({
                        ...rawSheet,
                        sheets: (rawSheet.sheets || []).map((s) => ({
                          ...s,
                          rows: (s.rows || []).map((r) =>
                            Array.isArray(r) ? r : ((r as unknown as { cells?: Array<string | number> }).cells || []),
                          ),
                        })),
                      });
                      setDocSpec(null);
                    } else if (item.metadata.document) {
                      const rawDoc = item.metadata.document as DocumentSpec;
                      setFormat(item.type as 'pdf' | 'docx');
                      setHideLunaBranding(Boolean(rawDoc.hideLunaBranding));
                      setDocSpec({
                        ...rawDoc,
                        sections: (rawDoc.sections || []).map((sec) => ({
                          ...sec,
                          table: sec.table
                            ? {
                                headers: sec.table.headers || [],
                                rows: (sec.table.rows || []).map((r) =>
                                  Array.isArray(r) ? r : ((r as unknown as { cells?: string[] }).cells || []),
                                ),
                              }
                            : undefined,
                        })),
                      });
                      setSheetSpec(null);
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
