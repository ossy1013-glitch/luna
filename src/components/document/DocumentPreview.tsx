import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileCheck2,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { DocumentSpec } from '../../types/luna';
import {
  DOCUMENT_FONT_OPTIONS,
  getTemplateConfig,
} from '../../services/document/documentTemplates';
import {
  getSectionParagraphs,
  isDocumentRtl,
  safeHttpUrl,
} from '../../services/document/documentFormatter';
import { generatePDFBlob } from '../../services/document/generatePDF';

interface DocumentPreviewProps {
  docSpec: DocumentSpec;
  activeTab?: 'canvas' | 'pdf';
  onTabChange?: (tab: 'canvas' | 'pdf') => void;
}

export function DocumentPreview({
  docSpec,
  activeTab,
  onTabChange,
}: DocumentPreviewProps) {
  const [internalTab, setInternalTab] = useState<'canvas' | 'pdf'>('canvas');
  const tab = activeTab ?? internalTab;
  const setTab = (next: 'canvas' | 'pdf') => {
    setInternalTab(next);
    onTabChange?.(next);
  };

  // Real PDF.js rendered preview state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<{ numPages: number; getPage: (n: number) => Promise<unknown>; destroy?: () => Promise<void> } | null>(null);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pdfPage, setPdfPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');

  const tpl = getTemplateConfig(docSpec.template);
  const isRtl = isDocumentRtl(docSpec);
  const hideBrand = Boolean(docSpec.hideLunaBranding);
  const pageSize = docSpec.pageSize || tpl.defaultPageSize;
  const includeCover = docSpec.includeCoverPage ?? tpl.includeCoverByDefault;
  const includeToc = docSpec.includeTableOfContents ?? tpl.includeTocByDefault;
  const showBorders = docSpec.showPageBorders ?? tpl.showPageBordersByDefault;
  const fontFamily = docSpec.fontFamily || tpl.defaultFontFamily;
  const fontOption =
    DOCUMENT_FONT_OPTIONS.find((f) => f.id === fontFamily) || DOCUMENT_FONT_OPTIONS[0];
  const baseFontSize = docSpec.fontSize || tpl.defaultFontSize;

  // Render real PDF bytes using pdfjs-dist when switching to PDF tab or updating spec
  useEffect(() => {
    if (tab !== 'pdf') return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setPdfLoading(true);
      setPdfError('');
      try {
        const [{ blob }, pdfjsLib] = await Promise.all([
          generatePDFBlob({ ...docSpec, sources: undefined }),
          import('pdfjs-dist'),
        ]);
        if (cancelled) return;

        // Configure worker URL compatible with Vite ESM bundling
        if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
            'pdfjs-dist/build/pdf.worker.min.mjs',
            import.meta.url,
          ).toString();
        }

        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (pdfDocRef.current?.destroy) {
          await pdfDocRef.current.destroy().catch(() => {});
        }
        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const loaded = (await loadingTask.promise) as unknown as {
          numPages: number;
          getPage: (n: number) => Promise<unknown>;
          destroy?: () => Promise<void>;
        };
        if (cancelled) {
          await loaded.destroy?.().catch(() => {});
          return;
        }
        pdfDocRef.current = loaded;
        setPdfPageCount(loaded.numPages);
        setPdfPage((prev) => Math.min(Math.max(1, prev), loaded.numPages));
      } catch (err) {
        if (!cancelled) {
          setPdfError(err instanceof Error ? err.message : 'Unable to render PDF preview.');
        }
      } finally {
        if (!cancelled) setPdfLoading(false);
      }
    }, 320);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [tab, docSpec]);

  // Draw active page onto <canvas>
  useEffect(() => {
    if (tab !== 'pdf' || !pdfDocRef.current || !canvasRef.current || pdfPage < 1) return;
    let cancelled = false;
    (async () => {
      try {
        const page = (await pdfDocRef.current!.getPage(pdfPage)) as {
          getViewport: (opts: { scale: number }) => { width: number; height: number };
          render: (opts: {
            canvasContext: CanvasRenderingContext2D;
            viewport: { width: number; height: number };
          }) => { promise: Promise<void> };
        };
        if (cancelled || !canvasRef.current) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: 1.15 * zoom * dpr });
        const canvas = canvasRef.current;
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport }).promise;
      } catch {
        // Ignore transient cancellation render errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, pdfPage, pdfPageCount, zoom]);

  const aspectClass = pageSize === 'LETTER' ? 'max-w-[720px]' : 'max-w-[690px]';

  return (
    <div className="space-y-3">
      {/* Preview Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] dark:bg-[#1C202B] border border-[#E2E8F0] dark:border-[#2A3042]">
          <button
            type="button"
            onClick={() => setTab('canvas')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
              tab === 'canvas'
                ? 'bg-white dark:bg-[#141720] text-[#0F172A] dark:text-[#F1F5F9] shadow-2xs'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Formatted Preview</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('pdf')}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium transition-colors ${
              tab === 'pdf'
                ? 'bg-white dark:bg-[#141720] text-[#0F172A] dark:text-[#F1F5F9] shadow-2xs'
                : 'text-[#64748B] dark:text-[#94A3B8] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Exact PDF Pages</span>
          </button>
        </div>

        {tab === 'pdf' && pdfPageCount > 0 && (
          <div className="flex items-center gap-1.5 text-xs text-[#475569] dark:text-[#CBD5E1]">
            <button
              type="button"
              disabled={pdfPage <= 1}
              onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
              className="p-1 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] disabled:opacity-35"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="tabular-nums px-1">
              {pdfPage} / {pdfPageCount}
            </span>
            <button
              type="button"
              disabled={pdfPage >= pdfPageCount}
              onClick={() => setPdfPage((p) => Math.min(pdfPageCount, p + 1))}
              className="p-1 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] disabled:opacity-35"
              aria-label="Next page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <span className="w-px h-4 bg-[#E2E8F0] dark:bg-[#2A3042] mx-1" />
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
              className="p-1 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042]"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="tabular-nums text-[11px] w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
              className="p-1 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042]"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Exact PDF.js Rendered Canvas */}
      {tab === 'pdf' && (
        <div className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#E2E8F0]/55 dark:bg-[#0B0D12] p-4 min-h-[420px] overflow-auto flex flex-col items-center justify-center">
          {pdfLoading && (
            <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] py-10">
              <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
              <span>Rendering exact PDF pages...</span>
            </div>
          )}
          {!pdfLoading && pdfError && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3 max-w-md text-center">
              {pdfError}
            </div>
          )}
          {!pdfLoading && !pdfError && (
            <canvas
              ref={canvasRef}
              className="rounded shadow-lg bg-white max-w-full h-auto"
            />
          )}
        </div>
      )}

      {/* Template-Styled HTML Paper Preview */}
      {tab === 'canvas' && (
        <div className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-[#E2E8F0]/50 dark:bg-[#0B0D12] p-3 sm:p-5 overflow-x-auto">
          <article
            dir={isRtl ? 'rtl' : 'ltr'}
            style={{
              fontFamily: fontOption.previewStack,
              fontSize: `${Math.max(12, baseFontSize * 1.28)}px`,
              color: `#${tpl.textColor}`,
              borderColor: showBorders ? `#${tpl.accentColor}` : undefined,
            }}
            className={`${aspectClass} mx-auto bg-white shadow-md rounded-sm overflow-hidden ${
              showBorders ? 'border-2' : 'border border-slate-200'
            }`}
          >
            {/* Cover / Header Area */}
            {includeCover ? (
              <div className="relative border-b border-slate-200">
                {(tpl.coverStyle === 'editorial-band' || tpl.coverStyle === 'executive-split') && (
                  <div
                    className="h-3 w-full"
                    style={{ backgroundColor: `#${tpl.primaryColor}` }}
                  />
                )}
                <div
                  className={`px-8 py-12 ${
                    tpl.coverStyle === 'academic-center' || tpl.coverStyle === 'classic-frame'
                      ? 'text-center'
                      : ''
                  }`}
                  style={
                    tpl.coverStyle === 'executive-split'
                      ? { background: `linear-gradient(105deg, #${tpl.primaryColor} 0%, #${tpl.primaryColor} 14px, #FFFFFF 14px)` }
                      : undefined
                  }
                >
                  <div
                    className="text-[11px] font-bold tracking-[0.14em] uppercase mb-3"
                    style={{ color: `#${tpl.accentColor}` }}
                  >
                    {!hideBrand ? 'LUNA AI · ' : ''}
                    {docSpec.docType || tpl.badgeText}
                  </div>
                  <h1
                    className="text-3xl font-bold leading-tight mb-3 break-words"
                    style={{ color: `#${tpl.primaryColor}` }}
                  >
                    {docSpec.title}
                  </h1>
                  {docSpec.subtitle && (
                    <p
                      className="text-base leading-relaxed mb-5 break-words"
                      style={{ color: `#${tpl.mutedColor}` }}
                    >
                      {docSpec.subtitle}
                    </p>
                  )}
                  <div
                    className={`w-16 h-1 rounded-full mb-5 ${
                      tpl.coverStyle === 'academic-center' || tpl.coverStyle === 'classic-frame'
                        ? 'mx-auto'
                        : ''
                    }`}
                    style={{ backgroundColor: `#${tpl.accentColor}` }}
                  />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" style={{ color: `#${tpl.mutedColor}` }}>
                    {docSpec.author && <span>{docSpec.author}</span>}
                    {docSpec.organization && <span>{docSpec.organization}</span>}
                    {docSpec.date && <span>{docSpec.date}</span>}
                  </div>
                </div>
              </div>
            ) : (
              <div
                className="px-8 pt-7 pb-5 border-b-2"
                style={{ borderColor: `#${tpl.accentColor}` }}
              >
                <div
                  className="text-[10px] font-bold tracking-[0.14em] uppercase mb-1.5"
                  style={{ color: `#${tpl.accentColor}` }}
                >
                  {!hideBrand ? 'LUNA AI · ' : ''}
                  {docSpec.docType || tpl.badgeText}
                </div>
                <h1
                  className="text-2xl font-bold leading-tight break-words"
                  style={{ color: `#${tpl.primaryColor}` }}
                >
                  {docSpec.title}
                </h1>
                {docSpec.subtitle && (
                  <p className="text-sm mt-1 break-words" style={{ color: `#${tpl.mutedColor}` }}>
                    {docSpec.subtitle}
                  </p>
                )}
              </div>
            )}

            <div className="px-8 py-6 space-y-6">
              {/* Executive Summary */}
              {docSpec.executiveSummary && (
                <div
                  className="rounded-lg p-4 border-s-4"
                  style={{
                    backgroundColor: `#${tpl.softBgColor}`,
                    borderColor: `#${tpl.accentColor}`,
                  }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider mb-1.5"
                    style={{ color: `#${tpl.primaryColor}` }}
                  >
                    {isRtl ? 'الملخص التنفيذي' : 'Executive Summary'}
                  </div>
                  <p className="leading-relaxed whitespace-pre-line text-[0.95em] break-words">
                    {docSpec.executiveSummary}
                  </p>
                </div>
              )}

              {/* Table of Contents */}
              {includeToc && (docSpec.sections || []).length >= 2 && (
                <div
                  className="rounded-lg border p-4 space-y-1.5"
                  style={{ borderColor: `#${tpl.borderColor}` }}
                >
                  <div
                    className="text-[11px] font-bold uppercase tracking-wider mb-2"
                    style={{ color: `#${tpl.primaryColor}` }}
                  >
                    {isRtl ? 'فهرس المحتويات' : 'Table of Contents'}
                  </div>
                  {(docSpec.sections || []).map((sec, i) => (
                    <div
                      key={sec.id || i}
                      className={`flex items-center justify-between text-xs gap-2 ${
                        sec.level === 2 ? 'ps-4' : sec.level === 3 ? 'ps-8' : 'font-semibold'
                      }`}
                    >
                      <span className="truncate">
                        {i + 1}. {sec.heading}
                      </span>
                      <span className="flex-1 border-b border-dotted border-slate-300" />
                      <span className="tabular-nums text-slate-400">
                        {includeCover ? i + 2 : i + 1}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* Body Sections */}
              {(docSpec.sections || []).map((sec, idx) => {
                const paras = getSectionParagraphs(sec);
                const imgSrc =
                  sec.image?.dataUrl || sec.image?.thumbnailUrl || sec.image?.imageUrl;
                const HeadingTag = sec.level === 3 ? 'h3' : sec.level === 2 ? 'h2' : 'h1';
                const headingSizeClass =
                  sec.level === 3
                    ? 'text-[1.05em]'
                    : sec.level === 2
                      ? 'text-[1.2em]'
                      : 'text-[1.35em] border-b pb-1.5';

                return (
                  <section
                    key={sec.id || idx}
                    className={`space-y-3 ${sec.pageBreakBefore ? 'pt-5 border-t-2 border-dashed border-slate-300' : ''}`}
                  >
                    <HeadingTag
                      className={`font-bold leading-snug break-words ${headingSizeClass}`}
                      style={{
                        color: `#${tpl.primaryColor}`,
                        borderColor: sec.level === 1 || !sec.level ? `#${tpl.borderColor}` : undefined,
                      }}
                    >
                      {sec.heading}
                    </HeadingTag>

                    {sec.subheading && (
                      <div
                        className="text-[0.95em] font-semibold"
                        style={{ color: `#${tpl.accentColor}` }}
                      >
                        {sec.subheading}
                      </div>
                    )}

                    {paras.map((p, pi) => (
                      <p key={pi} className="leading-[1.6] break-words">
                        {p}
                      </p>
                    ))}

                    {sec.quote && (
                      <blockquote
                        className="border-s-4 ps-4 py-2 italic rounded-e-md break-words"
                        style={{
                          borderColor: `#${tpl.accentColor}`,
                          backgroundColor: `#${tpl.softBgColor}`,
                        }}
                      >
                        {sec.quote}
                      </blockquote>
                    )}

                    {sec.callout?.text && (
                      <div
                        className="rounded-lg p-3.5 border text-[0.92em]"
                        style={{
                          borderColor: `#${tpl.borderColor}`,
                          backgroundColor: `#${tpl.softBgColor}`,
                        }}
                      >
                        {sec.callout.title && (
                          <div
                            className="font-bold mb-1"
                            style={{ color: `#${tpl.primaryColor}` }}
                          >
                            {sec.callout.title}
                          </div>
                        )}
                        <p className="leading-relaxed">{sec.callout.text}</p>
                      </div>
                    )}

                    {sec.bullets && sec.bullets.length > 0 && (
                      <ul className="list-disc ps-6 space-y-1 text-[0.95em]">
                        {sec.bullets.map((b, bi) => (
                          <li key={bi} className="break-words leading-relaxed">
                            {b}
                          </li>
                        ))}
                      </ul>
                    )}

                    {sec.orderedList && sec.orderedList.length > 0 && (
                      <ol className="list-decimal ps-6 space-y-1 text-[0.95em]">
                        {sec.orderedList.map((item, oi) => (
                          <li key={oi} className="break-words leading-relaxed">
                            {item}
                          </li>
                        ))}
                      </ol>
                    )}

                    {imgSrc && (
                      <figure className="my-3 text-center space-y-1.5">
                        <img
                          src={imgSrc}
                          alt={sec.image?.caption || sec.heading}
                          className="max-h-72 mx-auto rounded-md border border-slate-200 object-contain"
                        />
                        {sec.image?.caption && (
                          <figcaption
                            className="text-[0.82em] italic"
                            style={{ color: `#${tpl.mutedColor}` }}
                          >
                            {sec.image.caption}
                          </figcaption>
                        )}
                      </figure>
                    )}

                    {sec.table && sec.table.headers?.length > 0 && (
                      <div className="space-y-1.5">
                        {sec.table.caption && (
                          <div
                            className="text-[0.85em] font-semibold"
                            style={{ color: `#${tpl.mutedColor}` }}
                          >
                            {sec.table.caption}
                          </div>
                        )}
                        <div className="overflow-x-auto">
                          <table className="w-full text-[0.88em] border-collapse">
                            <thead>
                              <tr style={{ backgroundColor: `#${tpl.primaryColor}`, color: '#FFFFFF' }}>
                                {sec.table.headers.map((h, hi) => (
                                  <th
                                    key={hi}
                                    className="px-3 py-2 text-start font-semibold border border-black/10"
                                  >
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {(sec.table.rows || []).map((row, ri) => (
                                <tr
                                  key={ri}
                                  style={
                                    ri % 2 === 1
                                      ? { backgroundColor: `#${tpl.softBgColor}` }
                                      : undefined
                                  }
                                >
                                  {(Array.isArray(row) ? row : []).map((cell, ci) => (
                                    <td
                                      key={ci}
                                      className="px-3 py-2 border border-slate-200 break-words tabular-nums"
                                    >
                                      {cell}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {sec.hyperlinks && sec.hyperlinks.length > 0 && (
                      <div className="flex flex-wrap gap-3 text-[0.88em]">
                        {sec.hyperlinks.map((link, li) => {
                          const href = safeHttpUrl(link.url);
                          if (!href) return null;
                          return (
                            <a
                              key={li}
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 underline"
                              style={{ color: `#${tpl.accentColor}` }}
                            >
                              <span>{link.label || href}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          );
                        })}
                      </div>
                    )}

                    {sec.footnotes && sec.footnotes.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 text-[0.78em] space-y-0.5" style={{ color: `#${tpl.mutedColor}` }}>
                        {sec.footnotes.map((fn, fi) => (
                          <div key={fi}>
                            [{fi + 1}] {fn}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}

              {/* Footer */}
              <div
                className="pt-4 mt-6 border-t flex items-center justify-between text-[11px]"
                style={{ borderColor: `#${tpl.borderColor}`, color: `#${tpl.mutedColor}` }}
              >
                <span>{hideBrand ? docSpec.organization || docSpec.title : 'LUNA AI'}</span>
                <span>{pageSize === 'LETTER' ? 'US Letter' : 'A4'}</span>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
