import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ImagePlus,
  Link2,
  List,
  ListOrdered,
  Plus,
  Quote,
  Scissors,
  Table as TableIcon,
  Trash2,
  X,
} from 'lucide-react';
import type { DocumentSection, DocumentSpec, DocumentTable } from '../../types/luna';
import { isDocumentRtl } from '../../services/document/documentFormatter';

interface DocumentEditorProps {
  docSpec: DocumentSpec;
  onChange: (next: DocumentSpec) => void;
  onError: (msg: string) => void;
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

function linesToArray(text: string): string[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean);
}

export function DocumentEditor({ docSpec, onChange, onError }: DocumentEditorProps) {
  const fileRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const [collapsedMap, setCollapsedMap] = useState<Record<number, boolean>>({});
  const isRtl = isDocumentRtl(docSpec);

  const sections = docSpec.sections || [];

  const updateSection = (idx: number, patch: Partial<DocumentSection>) => {
    const next = [...sections];
    next[idx] = { ...next[idx], ...patch };
    onChange({ ...docSpec, sections: next });
  };

  const addSection = () => {
    const newSec: DocumentSection = {
      id: `sec_${Date.now()}_${sections.length + 1}`,
      heading: isRtl ? 'قسم جديد' : 'New Section',
      level: 1,
      body: '',
      paragraphs: [],
    };
    onChange({ ...docSpec, sections: [...sections, newSec] });
  };

  const removeSection = (idx: number) => {
    if (sections.length <= 1) {
      onError('A document must contain at least one section.');
      return;
    }
    const next = sections.filter((_, i) => i !== idx);
    onChange({ ...docSpec, sections: next });
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    [next[idx], next[target]] = [next[target], next[idx]];
    onChange({ ...docSpec, sections: next });
  };

  const handleImageUpload = async (idx: number, file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) {
      onError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    try {
      onError('');
      const dataUrl = await compressImageToDataUrl(file);
      const sec = sections[idx];
      updateSection(idx, {
        image: {
          dataUrl,
          caption: sec.image?.caption || sec.heading || docSpec.title,
        },
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  const ensureTable = (idx: number) => {
    const sec = sections[idx];
    if (sec.table) return;
    const newTable: DocumentTable = {
      caption: '',
      headers: isRtl ? ['العمود 1', 'العمود 2', 'العمود 3'] : ['Column 1', 'Column 2', 'Column 3'],
      rows: [
        ['', '', ''],
        ['', '', ''],
      ],
    };
    updateSection(idx, { table: newTable });
  };

  const updateTable = (idx: number, updater: (t: DocumentTable) => DocumentTable | undefined) => {
    const sec = sections[idx];
    if (!sec.table) return;
    updateSection(idx, { table: updater(sec.table) });
  };

  const addHyperlink = (idx: number) => {
    const sec = sections[idx];
    const links = [...(sec.hyperlinks || []), { label: '', url: 'https://' }];
    updateSection(idx, { hyperlinks: links });
  };

  return (
    <div className="space-y-4" dir={isRtl ? 'rtl' : 'ltr'}>
      {/* Document Metadata Card */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] p-4 space-y-3">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2563EB]">
          Document Details
        </div>

        <div className="space-y-2.5">
          <input
            type="text"
            value={docSpec.title}
            onChange={(e) => onChange({ ...docSpec, title: e.target.value })}
            placeholder={isRtl ? 'عنوان المستند' : 'Document Title'}
            className="w-full font-display text-lg font-bold bg-transparent text-[#0F172A] dark:text-[#F8FAFC] border-b border-[#E2E8F0] dark:border-[#242938] pb-1.5 focus:outline-none focus:border-[#2563EB]"
          />

          <input
            type="text"
            value={docSpec.subtitle || ''}
            onChange={(e) => onChange({ ...docSpec, subtitle: e.target.value })}
            placeholder={isRtl ? 'عنوان فرعي (اختياري)' : 'Subtitle (optional)'}
            className="w-full text-sm bg-transparent text-[#475569] dark:text-[#94A3B8] border-b border-[#E2E8F0]/70 dark:border-[#242938] pb-1 focus:outline-none focus:border-[#2563EB]"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <input
              type="text"
              value={docSpec.author || ''}
              onChange={(e) => onChange({ ...docSpec, author: e.target.value })}
              placeholder={isRtl ? 'المؤلف' : 'Author'}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            />
            <input
              type="text"
              value={docSpec.organization || ''}
              onChange={(e) => onChange({ ...docSpec, organization: e.target.value })}
              placeholder={isRtl ? 'الجهة / المؤسسة' : 'Organization'}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            />
            <input
              type="text"
              value={docSpec.date || ''}
              onChange={(e) => onChange({ ...docSpec, date: e.target.value })}
              placeholder={isRtl ? 'التاريخ' : 'Date'}
              className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="space-y-1 pt-1">
            <label className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">
              {isRtl ? 'الملخص التنفيذي' : 'Executive Summary / Abstract'}
            </label>
            <textarea
              value={docSpec.executiveSummary || ''}
              onChange={(e) => onChange({ ...docSpec, executiveSummary: e.target.value })}
              rows={3}
              placeholder={isRtl ? 'اكتب ملخصاً موجزاً...' : 'Brief executive summary or abstract (optional)...'}
              className="w-full p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#EFF6FF]/40 dark:bg-[#172033]/50 text-xs leading-relaxed text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none focus:border-[#2563EB] resize-y"
            />
          </div>
        </div>
      </div>

      {/* Sections */}
      <div className="space-y-3">
        {sections.map((sec, idx) => {
          const isCollapsed = Boolean(collapsedMap[idx]);
          const previewSrc = sec.image?.dataUrl || sec.image?.thumbnailUrl || sec.image?.imageUrl;
          const bodyValue =
            sec.body || (Array.isArray(sec.paragraphs) ? sec.paragraphs.join('\n\n') : '');

          return (
            <div
              key={sec.id || idx}
              className="rounded-xl border border-[#E2E8F0] dark:border-[#242938] bg-white dark:bg-[#141720] overflow-hidden"
            >
              {/* Section Header Bar */}
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-[#0E1016]/70 border-b border-[#E2E8F0] dark:border-[#242938]">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedMap((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                    className="p-1 rounded hover:bg-[#E2E8F0]/60 dark:hover:bg-[#1C202B] text-[#64748B]"
                    aria-label={isCollapsed ? 'Expand section' : 'Collapse section'}
                  >
                    {isCollapsed ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#2563EB] shrink-0">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <select
                    aria-label="Heading level"
                    value={String(sec.level || 1)}
                    onChange={(e) =>
                      updateSection(idx, { level: Number(e.target.value) as 1 | 2 | 3 })
                    }
                    className="px-1.5 py-0.5 rounded border border-[#E2E8F0] dark:border-[#2A3042] bg-white dark:bg-[#141720] text-[10px] font-semibold text-[#475569] dark:text-[#CBD5E1]"
                  >
                    <option value="1">H1</option>
                    <option value="2">H2</option>
                    <option value="3">H3</option>
                  </select>
                  <input
                    type="text"
                    value={sec.heading || ''}
                    onChange={(e) => updateSection(idx, { heading: e.target.value })}
                    placeholder={isRtl ? 'عنوان القسم' : 'Section Heading'}
                    className="flex-1 min-w-0 text-sm font-semibold bg-transparent text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Move up"
                    disabled={idx === 0}
                    onClick={() => moveSection(idx, -1)}
                    className="p-1 rounded hover:bg-[#E2E8F0]/70 dark:hover:bg-[#1C202B] text-[#64748B] disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Move down"
                    disabled={idx === sections.length - 1}
                    onClick={() => moveSection(idx, 1)}
                    className="p-1 rounded hover:bg-[#E2E8F0]/70 dark:hover:bg-[#1C202B] text-[#64748B] disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Delete section"
                    onClick={() => removeSection(idx)}
                    className="p-1 rounded hover:bg-red-500/10 text-[#64748B] hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {!isCollapsed && (
                <div className="p-4 space-y-3">
                  <input
                    type="text"
                    value={sec.subheading || ''}
                    onChange={(e) => updateSection(idx, { subheading: e.target.value })}
                    placeholder={isRtl ? 'عنوان فرعي للقسم (اختياري)' : 'Optional subheading'}
                    className="w-full text-xs font-medium bg-transparent text-[#475569] dark:text-[#94A3B8] border-b border-dashed border-[#E2E8F0] dark:border-[#242938] pb-1 focus:outline-none focus:border-[#2563EB]"
                  />

                  <textarea
                    value={bodyValue}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateSection(idx, {
                        body: val,
                        paragraphs: val
                          .split(/\n{2,}/)
                          .map((p) => p.trim())
                          .filter(Boolean),
                      });
                    }}
                    rows={4}
                    placeholder={isRtl ? 'اكتب محتوى الفقرات (افصل بينها بسطر فارغ)...' : 'Write section paragraphs (separate paragraphs with a blank line)...'}
                    className="w-full p-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC]/60 dark:bg-[#0E1016]/40 text-xs sm:text-[13px] leading-relaxed text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none focus:border-[#2563EB] resize-y"
                  />

                  {/* Quick Insert Element Strip */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={(el) => {
                        fileRefs.current[idx] = el;
                      }}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        void handleImageUpload(idx, file);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileRefs.current[idx]?.click()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <ImagePlus className="w-3 h-3" />
                      <span>{previewSrc ? 'Replace Photo' : 'Photo'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => ensureTable(idx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <TableIcon className="w-3 h-3" />
                      <span>Table</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(idx, {
                          bullets: sec.bullets && sec.bullets.length > 0 ? sec.bullets : [''],
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <List className="w-3 h-3" />
                      <span>Bullets</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(idx, {
                          orderedList:
                            sec.orderedList && sec.orderedList.length > 0 ? sec.orderedList : [''],
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <ListOrdered className="w-3 h-3" />
                      <span>Numbered</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateSection(idx, { quote: sec.quote ?? '' })
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <Quote className="w-3 h-3" />
                      <span>Quote</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => addHyperlink(idx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB]"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>Link</span>
                    </button>
                    <label className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#E2E8F0] dark:border-[#2A3042] text-[11px] text-[#475569] dark:text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(sec.pageBreakBefore)}
                        onChange={(e) => updateSection(idx, { pageBreakBefore: e.target.checked })}
                        className="accent-[#2563EB]"
                      />
                      <Scissors className="w-3 h-3" />
                      <span>Page break</span>
                    </label>
                  </div>

                  {/* Bullet List Editor */}
                  {sec.bullets !== undefined && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[#64748B]">Bullet Points (one per line)</span>
                        <button
                          type="button"
                          onClick={() => updateSection(idx, { bullets: undefined })}
                          className="text-[10px] text-red-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                      <textarea
                        value={(sec.bullets || []).join('\n')}
                        onChange={(e) =>
                          updateSection(idx, { bullets: linesToArray(e.target.value) })
                        }
                        rows={Math.max(2, Math.min(6, (sec.bullets || []).length + 1))}
                        placeholder="First point&#10;Second point"
                        className="w-full p-2 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  )}

                  {/* Ordered List Editor */}
                  {sec.orderedList !== undefined && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[#64748B]">Numbered List (one per line)</span>
                        <button
                          type="button"
                          onClick={() => updateSection(idx, { orderedList: undefined })}
                          className="text-[10px] text-red-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                      <textarea
                        value={(sec.orderedList || []).join('\n')}
                        onChange={(e) =>
                          updateSection(idx, { orderedList: linesToArray(e.target.value) })
                        }
                        rows={Math.max(2, Math.min(6, (sec.orderedList || []).length + 1))}
                        placeholder="Step one&#10;Step two"
                        className="w-full p-2 rounded-lg border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-xs text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none focus:border-[#2563EB]"
                      />
                    </div>
                  )}

                  {/* Blockquote Editor */}
                  {sec.quote !== undefined && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-[#64748B]">Highlight Quote</span>
                        <button
                          type="button"
                          onClick={() => updateSection(idx, { quote: undefined })}
                          className="text-[10px] text-red-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                      <textarea
                        value={sec.quote}
                        onChange={(e) => updateSection(idx, { quote: e.target.value })}
                        rows={2}
                        placeholder="Enter highlighted quote..."
                        className="w-full p-2 rounded-lg border-s-2 border-[#2563EB] bg-[#EFF6FF]/40 dark:bg-[#172033]/50 text-xs italic text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none"
                      />
                    </div>
                  )}

                  {/* Editable Image Card */}
                  {previewSrc && (
                    <figure className="rounded-lg border border-[#E2E8F0] dark:border-[#242938] bg-[#F8FAFC] dark:bg-[#0E1016] p-2 space-y-2 relative max-w-md">
                      <button
                        type="button"
                        title="Remove photo"
                        onClick={() => updateSection(idx, { image: undefined })}
                        className="absolute top-3 right-3 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <img
                        src={previewSrc}
                        alt={sec.image?.caption || sec.heading}
                        className="w-full max-h-48 object-cover rounded-md"
                      />
                      <input
                        type="text"
                        value={sec.image?.caption || ''}
                        placeholder="Image caption..."
                        onChange={(e) =>
                          updateSection(idx, {
                            image: { ...(sec.image || {}), caption: e.target.value },
                          })
                        }
                        className="w-full text-center text-[11px] italic text-[#64748B] dark:text-[#94A3B8] bg-transparent focus:outline-none focus:text-[#0F172A] dark:focus:text-[#F1F5F9]"
                      />
                    </figure>
                  )}

                  {/* Editable Table */}
                  {sec.table && (
                    <div className="rounded-lg border border-[#E2E8F0] dark:border-[#242938] p-2.5 space-y-2 bg-[#F8FAFC]/50 dark:bg-[#0E1016]/50">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="text"
                          value={sec.table.caption || ''}
                          onChange={(e) =>
                            updateTable(idx, (t) => ({ ...t, caption: e.target.value }))
                          }
                          placeholder="Table caption (optional)"
                          className="text-[11px] font-medium bg-transparent text-[#475569] dark:text-[#CBD5E1] focus:outline-none flex-1 min-w-[140px]"
                        />
                        <div className="flex items-center gap-1.5 text-[10px]">
                          <button
                            type="button"
                            onClick={() =>
                              updateTable(idx, (t) => ({
                                ...t,
                                rows: [...t.rows, Array(t.headers.length).fill('')],
                              }))
                            }
                            className="px-2 py-0.5 rounded border border-[#E2E8F0] dark:border-[#2A3042] hover:border-[#2563EB]"
                          >
                            + Row
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateTable(idx, (t) => ({
                                ...t,
                                headers: [...t.headers, `Col ${t.headers.length + 1}`],
                                rows: t.rows.map((r) => [...r, '']),
                              }))
                            }
                            className="px-2 py-0.5 rounded border border-[#E2E8F0] dark:border-[#2A3042] hover:border-[#2563EB]"
                          >
                            + Col
                          </button>
                          <button
                            type="button"
                            onClick={() => updateTable(idx, () => undefined)}
                            className="px-2 py-0.5 rounded text-red-500 hover:bg-red-500/10"
                          >
                            Delete table
                          </button>
                        </div>
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr>
                              {sec.table.headers.map((h, ci) => (
                                <th key={ci} className="p-0.5">
                                  <div className="flex items-center gap-0.5">
                                    <input
                                      type="text"
                                      value={h}
                                      onChange={(e) =>
                                        updateTable(idx, (t) => {
                                          const headers = [...t.headers];
                                          headers[ci] = e.target.value;
                                          return { ...t, headers };
                                        })
                                      }
                                      className="w-full min-w-[75px] px-2 py-1 rounded bg-[#EFF6FF] dark:bg-[#172033] text-[#1E3A8A] dark:text-[#93C5FD] font-semibold text-[11px] focus:outline-none border border-transparent focus:border-[#2563EB]"
                                    />
                                    {sec.table!.headers.length > 1 && (
                                      <button
                                        type="button"
                                        title="Remove column"
                                        onClick={() =>
                                          updateTable(idx, (t) => ({
                                            ...t,
                                            headers: t.headers.filter((_, i) => i !== ci),
                                            rows: t.rows.map((r) => r.filter((_, i) => i !== ci)),
                                          }))
                                        }
                                        className="text-[#94A3B8] hover:text-red-500 px-0.5"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </div>
                                </th>
                              ))}
                              <th className="w-6" />
                            </tr>
                          </thead>
                          <tbody>
                            {sec.table.rows.map((row, ri) => (
                              <tr key={ri}>
                                {sec.table!.headers.map((_, ci) => (
                                  <td key={ci} className="p-0.5">
                                    <input
                                      type="text"
                                      value={row[ci] ?? ''}
                                      onChange={(e) =>
                                        updateTable(idx, (t) => {
                                          const rows = t.rows.map((r) => [...r]);
                                          rows[ri][ci] = e.target.value;
                                          return { ...t, rows };
                                        })
                                      }
                                      className="w-full min-w-[75px] px-2 py-1 rounded bg-white dark:bg-[#141720] border border-[#E2E8F0] dark:border-[#242938] text-[11px] text-[#0F172A] dark:text-[#E2E8F0] focus:outline-none focus:border-[#2563EB]"
                                    />
                                  </td>
                                ))}
                                <td className="text-center">
                                  <button
                                    type="button"
                                    title="Delete row"
                                    onClick={() =>
                                      updateTable(idx, (t) => ({
                                        ...t,
                                        rows: t.rows.filter((_, i) => i !== ri),
                                      }))
                                    }
                                    className="text-[#94A3B8] hover:text-red-500 text-xs"
                                  >
                                    ×
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Hyperlinks Editor */}
                  {sec.hyperlinks && sec.hyperlinks.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[#64748B]">Hyperlinks</div>
                      {sec.hyperlinks.map((link, li) => (
                        <div key={li} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                          <input
                            type="text"
                            value={link.label}
                            placeholder="Link label"
                            onChange={(e) => {
                              const next = [...(sec.hyperlinks || [])];
                              next[li] = { ...link, label: e.target.value };
                              updateSection(idx, { hyperlinks: next });
                            }}
                            className="flex-1 min-w-[100px] px-2 py-1 rounded border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-[11px] focus:outline-none focus:border-[#2563EB]"
                          />
                          <input
                            type="url"
                            value={link.url}
                            placeholder="https://example.com"
                            onChange={(e) => {
                              const next = [...(sec.hyperlinks || [])];
                              next[li] = { ...link, url: e.target.value };
                              updateSection(idx, { hyperlinks: next });
                            }}
                            className="flex-1 min-w-[150px] px-2 py-1 rounded border border-[#E2E8F0] dark:border-[#2A3042] bg-[#F8FAFC] dark:bg-[#0E1016] text-[11px] focus:outline-none focus:border-[#2563EB]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = (sec.hyperlinks || []).filter((_, i) => i !== li);
                              updateSection(idx, { hyperlinks: next.length ? next : undefined });
                            }}
                            className="p-1 text-[#94A3B8] hover:text-red-500"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={addSection}
        className="w-full py-2.5 rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#2A3042] text-xs font-medium text-[#475569] dark:text-[#CBD5E1] hover:border-[#2563EB] hover:text-[#2563EB] hover:bg-[#EFF6FF]/40 dark:hover:bg-[#172033]/40 flex items-center justify-center gap-1.5 transition-colors"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>Add Section</span>
      </button>
    </div>
  );
}
