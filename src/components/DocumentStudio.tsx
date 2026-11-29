import { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2, X } from 'lucide-react';
import { makeSafeId, saveArtifactRecord } from '../lib/firebase';
import { triggerBlobDownload } from '../lib/exportHelper';
import type { DocumentSpec, GeneratedArtifact, LanguageCode, SpreadsheetSpec } from '../types/luna';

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
  const [autoDownload, setAutoDownload] = useState(true);
  const [useWebSearch, setUseWebSearch] = useState(true);
  const [docSpec, setDocSpec] = useState<DocumentSpec | null>(null);
  const [sheetSpec, setSheetSpec] = useState<SpreadsheetSpec | null>(null);
  const [planning, setPlanning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialDoc) {
      setFormat(initialDoc.format);
      setDocSpec(initialDoc.spec);
      setSheetSpec(null);
    }
  }, [initialDoc?.key]);

  const docHistory = artifacts.filter((a) => a.type === 'pdf' || a.type === 'docx' || a.type === 'xlsx');

  const downloadSpec = async (
    targetFormat: 'pdf' | 'docx' | 'xlsx',
    docToExport: DocumentSpec | null,
    sheetToExport: SpreadsheetSpec | null,
  ) => {
    setExporting(true);
    setError('');
    try {
      const res = await fetch('/api/documents/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          format: targetFormat,
          document: docToExport,
          spreadsheet: sheetToExport,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(data.error || 'Export failed.');
      }
      const blob = await res.blob();
      const slug = (docToExport?.title || sheetToExport?.title || 'luna-document')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 40);
      triggerBlobDownload(blob, `${slug || 'luna-document'}.${targetFormat}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export error.');
    } finally {
      setExporting(false);
    }
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || planning) return;
    setError('');
    setPlanning(true);
    try {
      const res = await fetch('/api/documents/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, format, language, pageTarget, useWebSearch }),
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
        setDocSpec(doc);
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

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#17151F] dark:text-[#F7F6FA]">
            Document Studio
          </h1>
          <p className="text-sm text-[#777386] dark:text-[#92909F]">
            Plan, edit, preview, and export real PDF reports, editable Word DOCX files, and Excel XLSX workbooks with formulas.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-[#F1EFF6] dark:bg-[#191922] rounded-xl">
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
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    format === item.id
                      ? 'bg-white dark:bg-[#111116] text-[#17151F] dark:text-[#F7F6FA] shadow-xs'
                      : 'text-[#777386] dark:text-[#92909F]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {format !== 'xlsx' && (
              <div className="flex items-center gap-2 text-xs text-[#777386] dark:text-[#92909F]">
                <span>Depth:</span>
                <select
                  value={pageTarget}
                  onChange={(e) => setPageTarget(Number(e.target.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-[#17151F] dark:text-[#F7F6FA]"
                >
                  <option value={5}>Concise (4-6 pages)</option>
                  <option value={8}>Standard (8-12 pages)</option>
                  <option value={14}>Comprehensive (15-20 pages)</option>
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
                : 'e.g. Create a professional report about renewable energy grid storage technologies, economics, and 2030 forecast.'
            }
            className="w-full p-3 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                'Renewable energy 2030 report',
                'Enterprise AI adoption proposal',
                'Quarterly SaaS financial model',
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPrompt(preset)}
                  className="px-2.5 py-1 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA]"
                >
                  {preset}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-xs text-[#777386] dark:text-[#92909F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useWebSearch}
                  onChange={(e) => setUseWebSearch(e.target.checked)}
                  className="accent-[#8057DC]"
                />
                <span>{format === 'pdf' ? 'Search web facts & images' : 'Search web facts'}</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-xs text-[#777386] dark:text-[#92909F] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoDownload}
                  onChange={(e) => setAutoDownload(e.target.checked)}
                  className="accent-[#8057DC]"
                />
                <span>Direct download</span>
              </label>

              <button
                type="button"
                onClick={handleGenerate}
                disabled={planning || !prompt.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50"
              >
                {planning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileText className="w-4 h-4" />}
                <span>
                  {planning
                    ? useWebSearch
                      ? 'Searching & Generating...'
                      : 'Generating...'
                    : autoDownload
                      ? `Generate & Download .${format.toUpperCase()}`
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

        {/* Live Editable Document Preview */}
        {docSpec && (
          <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E4E1EE] dark:border-[#292936]">
              <div className="flex-1 min-w-[220px]">
                <input
                  type="text"
                  value={docSpec.title}
                  onChange={(e) => setDocSpec({ ...docSpec, title: e.target.value })}
                  className="w-full font-display text-xl font-semibold bg-transparent focus:outline-none focus:border-b focus:border-[#8057DC]"
                />
                {docSpec.subtitle && (
                  <p className="text-xs text-[#777386] dark:text-[#92909F] mt-1">{docSpec.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={handleDownload}
                disabled={exporting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                <span>Download .{format.toUpperCase()}</span>
              </button>
            </div>

            {docSpec.executiveSummary && (
              <div className="p-4 rounded-xl bg-[#FAF9FC] dark:bg-[#191922] border border-[#E4E1EE] dark:border-[#292936] space-y-1.5">
                <div className="text-xs font-semibold text-[#8057DC] dark:text-[#B8A0FF]">
                  Executive Summary (Editable)
                </div>
                <textarea
                  value={docSpec.executiveSummary}
                  onChange={(e) => setDocSpec({ ...docSpec, executiveSummary: e.target.value })}
                  rows={3}
                  className="w-full bg-transparent text-sm leading-relaxed focus:outline-none resize-y"
                />
              </div>
            )}

            <div className="space-y-4">
              {(docSpec.sections || []).map((sec, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl border border-[#E4E1EE] dark:border-[#292936] space-y-2.5"
                >
                  <input
                    type="text"
                    value={sec.heading || ''}
                    onChange={(e) => {
                      const next = [...(docSpec.sections || [])];
                      next[idx] = { ...sec, heading: e.target.value };
                      setDocSpec({ ...docSpec, sections: next });
                    }}
                    className="w-full font-display text-base font-semibold bg-transparent focus:outline-none"
                  />
                  <textarea
                    value={sec.body || ''}
                    onChange={(e) => {
                      const next = [...(docSpec.sections || [])];
                      next[idx] = { ...sec, body: e.target.value };
                      setDocSpec({ ...docSpec, sections: next });
                    }}
                    rows={4}
                    className="w-full bg-transparent text-sm leading-relaxed text-[#777386] dark:text-[#C5C3D1] focus:outline-none"
                  />
                  {Array.isArray(sec.bullets) && sec.bullets.length > 0 && (
                    <ul className="list-disc ps-5 space-y-1 text-xs text-[#777386] dark:text-[#C5C3D1]">
                      {sec.bullets.map((b, bi) => (
                        <li key={bi} className="break-words">
                          {b}
                        </li>
                      ))}
                    </ul>
                  )}
                  {format === 'pdf' && sec.image?.imageUrl && (
                    <div className="inline-flex flex-col gap-1.5 w-44 rounded-lg border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] p-1.5 relative group">
                      <button
                        type="button"
                        title="Remove image"
                        onClick={() => {
                          const next = [...(docSpec.sections || [])];
                          next[idx] = { ...sec, image: undefined };
                          setDocSpec({ ...docSpec, sections: next });
                        }}
                        className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center opacity-80 hover:opacity-100"
                      >
                        <X className="w-3 h-3" />
                      </button>
                      <img
                        src={sec.image.thumbnailUrl || sec.image.imageUrl}
                        alt={sec.image.caption || sec.heading}
                        onError={(e) => {
                          const el = e.currentTarget;
                          if (sec.image?.imageUrl && el.src !== sec.image.imageUrl) {
                            el.src = sec.image.imageUrl;
                          } else {
                            el.style.display = 'none';
                          }
                        }}
                        className="w-full h-24 object-cover rounded"
                      />
                      {sec.image.caption && (
                        <span className="text-[11px] text-[#777386] dark:text-[#92909F] truncate">
                          {sec.image.caption}
                        </span>
                      )}
                    </div>
                  )}
                  {sec.table && (sec.table.headers || []).length > 0 && (
                    <div className="overflow-x-auto rounded-lg border border-[#E4E1EE] dark:border-[#292936]">
                      <table className="w-full text-xs">
                        <thead className="bg-[#F1EFF6] dark:bg-[#191922]">
                          <tr>
                            {(sec.table.headers || []).map((h, hi) => (
                              <th key={hi} className="px-3 py-2 text-start font-semibold">
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {(sec.table.rows || []).map((row, ri) => (
                            <tr key={ri} className="border-t border-[#E4E1EE] dark:border-[#292936]">
                              {(Array.isArray(row) ? row : []).map((cell, ci) => (
                                <td key={ci} className="px-3 py-2 tabular-nums">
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
              ))}
            </div>
          </div>
        )}

        {/* Live Spreadsheet Preview */}
        {sheetSpec && (
          <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#E4E1EE] dark:border-[#292936]">
              <div>
                <h2 className="font-display text-xl font-semibold">{sheetSpec.title}</h2>
                <p className="text-xs text-[#777386] dark:text-[#92909F]">
                  {(sheetSpec.sheets || []).length} worksheet(s) · Includes automatic Excel SUM & AVERAGE formulas
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownload}
                disabled={exporting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSpreadsheet className="w-3.5 h-3.5" />}
                <span>Download .XLSX</span>
              </button>
            </div>

            {(sheetSpec.sheets || []).map((sheet, si) => (
              <div key={si} className="space-y-2">
                <div className="text-xs font-semibold text-[#8057DC] dark:text-[#B8A0FF]">
                  Sheet: {sheet.name}
                </div>
                <div className="overflow-x-auto rounded-xl border border-[#E4E1EE] dark:border-[#292936]">
                  <table className="w-full text-xs">
                    <thead className="bg-[#F1EFF6] dark:bg-[#191922]">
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
                        <tr key={ri} className="border-t border-[#E4E1EE] dark:border-[#292936]">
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
            <h3 className="text-xs font-semibold text-[#777386] dark:text-[#92909F]">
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
                  className="text-start p-3.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] hover:border-[#8057DC] transition-colors"
                >
                  <div className="text-xs uppercase font-semibold text-[#8057DC] dark:text-[#B8A0FF]">
                    {item.type}
                  </div>
                  <div className="mt-1 text-sm font-medium truncate">{item.title}</div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
