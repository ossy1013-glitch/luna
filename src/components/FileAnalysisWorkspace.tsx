import { useRef, useState, type ChangeEvent } from 'react';
import { FileSearch, Loader2, Trash2, Upload } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import type { LanguageCode } from '../types/luna';

interface FileAnalysisWorkspaceProps {
  language: LanguageCode;
}

interface UploadedDoc {
  name: string;
  mimeType: string;
  size: number;
  base64Data: string;
}

export function FileAnalysisWorkspace({ language }: FileAnalysisWorkspaceProps) {
  const [files, setFiles] = useState<UploadedDoc[]>([]);
  const [action, setAction] = useState<'summarize' | 'qa' | 'extract' | 'tables' | 'compare' | 'report'>('summarize');
  const [question, setQuestion] = useState('');
  const [analysis, setAnalysis] = useState('');
  const [previews, setPreviews] = useState<Array<{ name: string; format: string; charCount: number; snippet: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    const next: UploadedDoc[] = [];
    for (const f of selected.slice(0, 4)) {
      if (f.size > 15 * 1024 * 1024) continue;
      const base64Data = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.readAsDataURL(f);
      });
      next.push({
        name: f.name,
        mimeType: f.type || 'application/octet-stream',
        size: f.size,
        base64Data,
      });
    }
    setFiles((prev) => [...prev, ...next].slice(0, 4));
    e.target.value = '';
  };

  const handleAnalyze = async () => {
    if (files.length === 0 || loading) return;
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/files/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files, action, question, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'File analysis failed.');
      setAnalysis(data.analysis || '');
      setPreviews(data.extractedPreviews || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#17151F] dark:text-[#F7F6FA]">
            File Analysis
          </h1>
          <p className="text-sm text-[#777386] dark:text-[#92909F]">
            Upload PDF, DOCX, PPTX, XLSX, CSV, TXT, or Images for grounded summarization, extraction, table reconstruction, and comparison.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5 space-y-4">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.pptx,.xlsx,.csv,.txt,.md,.json,image/*"
            className="hidden"
            onChange={handleFiles}
          />

          <div
            onClick={() => inputRef.current?.click()}
            className="cursor-pointer rounded-xl border border-dashed border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] p-6 text-center hover:border-[#8057DC] transition-colors"
          >
            <Upload className="w-6 h-6 mx-auto text-[#8057DC] dark:text-[#9670F5] mb-2" />
            <div className="text-sm font-medium">Click to upload documents (up to 4 files)</div>
            <div className="text-xs text-[#777386] dark:text-[#92909F] mt-1">
              Supports PDF, DOCX, PPTX, XLSX, CSV, TXT, and Images
            </div>
          </div>

          {files.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {files.map((f, idx) => (
                <div
                  key={idx}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-xs"
                >
                  <span className="font-medium truncate max-w-[180px]">{f.name}</span>
                  <span className="text-[#777386] tabular-nums">{Math.ceil(f.size / 1024)} KB</span>
                  <button
                    type="button"
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[#777386] hover:text-red-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 p-1 bg-[#F1EFF6] dark:bg-[#191922] rounded-xl w-fit">
            {(
              [
                { id: 'summarize', label: 'Summarize' },
                { id: 'qa', label: 'Ask Question' },
                { id: 'extract', label: 'Extract Entities' },
                { id: 'tables', label: 'Table Analysis' },
                { id: 'compare', label: 'Compare Files' },
                { id: 'report', label: 'Generate Report' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAction(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                  action === opt.id
                    ? 'bg-white dark:bg-[#111116] text-[#17151F] dark:text-[#F7F6FA] shadow-xs'
                    : 'text-[#777386] dark:text-[#92909F]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Optional specific question or extraction instructions..."
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm focus:outline-none focus:border-[#8057DC]"
            />
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={loading || files.length === 0}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileSearch className="w-4 h-4" />}
              <span>{loading ? 'Analyzing...' : 'Analyze Files'}</span>
            </button>
          </div>

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </div>
          )}
        </div>

        {previews.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {previews.map((p, idx) => (
              <div
                key={idx}
                className="p-3.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] text-xs space-y-1"
              >
                <div className="font-semibold flex items-center justify-between">
                  <span className="truncate">{p.name}</span>
                  <span className="text-[#8057DC] dark:text-[#B8A0FF] tabular-nums">
                    {p.format} · {p.charCount.toLocaleString()} chars
                  </span>
                </div>
                <p className="text-[#777386] dark:text-[#92909F] line-clamp-3">{p.snippet}</p>
              </div>
            ))}
          </div>
        )}

        {analysis && (
          <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6">
            <h2 className="font-display text-base font-semibold mb-3">Document Analysis</h2>
            <MarkdownRenderer content={analysis} />
          </div>
        )}
      </div>
    </div>
  );
}
