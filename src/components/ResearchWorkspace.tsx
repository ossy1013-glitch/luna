import { useState } from 'react';
import { Download, ExternalLink, Globe, Loader2, Search } from 'lucide-react';
import { MarkdownRenderer } from './MarkdownRenderer';
import { makeSafeId, saveArtifactRecord } from '../lib/firebase';
import type { Citation, GeneratedArtifact, LanguageCode } from '../types/luna';

interface ResearchWorkspaceProps {
  uid: string | null;
  emailVerified: boolean;
  language: LanguageCode;
  artifacts: GeneratedArtifact[];
}

export function ResearchWorkspace({
  uid,
  emailVerified,
  language,
  artifacts,
}: ResearchWorkspaceProps) {
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'quick' | 'deep' | 'planner' | 'report'>('deep');
  const [urlsText, setUrlsText] = useState('');
  const [stage, setStage] = useState('');
  const [output, setOutput] = useState('');
  const [sources, setSources] = useState<Citation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const researchHistory = artifacts.filter((a) => a.type === 'research');

  const handleRunResearch = async () => {
    if (!query.trim() || loading) return;
    setError('');
    setOutput('');
    setSources([]);
    setStage('Initializing research synthesis...');
    setLoading(true);

    const urls = urlsText
      .split(/[\n,\s]+/)
      .map((u) => u.trim())
      .filter((u) => u.startsWith('http://') || u.startsWith('https://'));

    try {
      const res = await fetch('/api/gemini/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, mode, urls, language }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({} as { error?: string }));
        throw new Error(data.error || 'Research request failed.');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('Stream unavailable.');
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let collectedSources: Citation[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          let payload: { type?: string; stage?: string; text?: string; sources?: Citation[]; error?: string };
          try {
            payload = JSON.parse(line.slice(6));
          } catch {
            continue;
          }
          if (payload.type === 'stage' && payload.stage) setStage(payload.stage);
          if (payload.type === 'chunk' && payload.text) {
            fullText += payload.text;
            setOutput(fullText);
          }
          if (payload.type === 'done') {
            collectedSources = payload.sources || [];
            setSources(collectedSources);
            setStage('Research complete');
          }
          if (payload.type === 'error') {
            throw new Error(payload.error || 'Research failed.');
          }
        }
      }

      if (uid && emailVerified && fullText) {
        await saveArtifactRecord(
          {
            id: makeSafeId('res'),
            type: 'research',
            title: query.trim().slice(0, 140),
            summary: fullText.slice(0, 500),
            metadata: {
              mode,
              sourceCount: collectedSources.length,
              fullReport: fullText.slice(0, 60000),
              sources: collectedSources.slice(0, 20),
            },
          },
          uid,
        ).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Research failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportPdf = async () => {
    if (!output) return;
    const res = await fetch('/api/documents/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        format: 'pdf',
        document: {
          title: query.trim() || 'LUNA Research Report',
          subtitle: `Deep Research · ${sources.length} Grounded Sources`,
          docType: 'Research Report',
          language,
          executiveSummary: output.slice(0, 600),
          sections: [
            {
              heading: 'Research Findings & Analysis',
              body: output.replace(/[#*`]/g, ''),
            },
            ...(sources.length > 0
              ? [
                  {
                    heading: 'Cited Sources',
                    body: 'Verified web sources retrieved during research:',
                    bullets: sources.map((s) => `${s.title} (${s.uri})`),
                  },
                ]
              : []),
          ],
        },
      }),
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'luna-research-report.pdf';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6 bg-[#FFFFFF] dark:bg-[#121215]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#14131A] dark:text-[#F2F2F6]">
            Web Research
          </h1>
          <p className="mt-1 text-sm text-[#666474] dark:text-[#9492A2]">
            Live web discovery, source comparison, claim verification, and structured cited reports.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/70 dark:bg-[#18181D] p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F1F0F6] dark:bg-[#202027] border border-[#E6E5EE]/60 dark:border-[#2A2A34] rounded-xl w-fit">
            {(
              [
                { id: 'quick', label: 'Quick Search' },
                { id: 'deep', label: 'Deep Research' },
                { id: 'planner', label: 'Research Planner' },
                { id: 'report', label: 'Research Report' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`px-3 py-1.5 rounded-[10px] text-xs font-medium transition-colors duration-150 whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-white dark:bg-[#121215] text-[#14131A] dark:text-[#F2F2F6] shadow-2xs'
                    : 'text-[#666474] dark:text-[#9492A2] hover:text-[#14131A] dark:hover:text-[#F2F2F6]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute start-3.5 top-3 text-[#666474] dark:text-[#9492A2]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRunResearch()}
                placeholder="Enter a research topic, market question, or technical comparison..."
                className="w-full ps-10 pe-4 py-2.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-sm text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
              />
            </div>
            <button
              type="button"
              onClick={handleRunResearch}
              disabled={loading || !query.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] dark:bg-[#9670F5] dark:hover:bg-[#A483F8] text-white text-sm font-medium transition-colors duration-150 disabled:opacity-45 whitespace-nowrap"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
              <span>{loading ? 'Researching...' : 'Start Research'}</span>
            </button>
          </div>

          <input
            type="text"
            value={urlsText}
            onChange={(e) => setUrlsText(e.target.value)}
            placeholder="Optional specific URLs to inspect and compare (space or comma separated)..."
            className="w-full px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#121215] text-xs text-[#14131A] dark:text-[#F2F2F6] focus:outline-none focus:border-[#7C52DC]"
          />

          {stage && (
            <div className="text-xs text-[#666474] dark:text-[#9492A2] flex items-center gap-2">
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7C52DC] dark:text-[#9670F5]" />}
              <span>{stage}</span>
            </div>
          )}

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </div>
          )}
        </div>

        {/* Skeleton Loading State before first streamed token */}
        {loading && !output && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-2 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-3">
              <div className="w-44 h-5 rounded-lg bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              <div className="h-3.5 w-[92%] rounded-md bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              <div className="h-3.5 w-[80%] rounded-md bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              <div className="h-3.5 w-[65%] rounded-md bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
            </div>
            <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-2.5">
              <div className="w-36 h-4 rounded-md bg-[#F1F0F6] dark:bg-[#202027] luna-skeleton" />
              <div className="h-14 rounded-xl bg-[#F7F7F9] dark:bg-[#202027]/70 luna-skeleton" />
              <div className="h-14 rounded-xl bg-[#F7F7F9] dark:bg-[#202027]/70 luna-skeleton" />
            </div>
          </div>
        )}

        {!loading && !output && sources.length === 0 && researchHistory.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9]/40 dark:bg-[#18181D]/40 px-6 py-10 text-center space-y-1.5">
            <Globe className="w-6 h-6 mx-auto text-[#7C52DC] dark:text-[#9670F5] opacity-80" />
            <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6]">
              Start a grounded web investigation
            </div>
            <p className="text-xs text-[#666474] dark:text-[#9492A2] max-w-md mx-auto">
              Ask a market, scientific, or technical question above. LUNA searches live sources, verifies claims, and compiles a cited report exportable to PDF.
            </p>
          </div>
        )}

        {(output || sources.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-2 rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E6E5EE] dark:border-[#2A2A34]">
                <h2 className="font-display text-base font-semibold">Research Output</h2>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium hover:border-[#7C52DC] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export PDF</span>
                </button>
              </div>
              <MarkdownRenderer content={output} isStreaming={loading} />
            </div>

            <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
                Verified Web Sources ({sources.length})
              </h3>
              {sources.length === 0 ? (
                <p className="text-xs text-[#666474] dark:text-[#9492A2]">
                  {loading ? 'Collecting source links...' : 'Sources appear here when grounded via web search.'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {sources.map((src, idx) => (
                    <a
                      key={idx}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-2.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] hover:border-[#7C52DC] transition-colors duration-150"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-[#14131A] dark:text-[#F2F2F6] line-clamp-2">
                          {src.title}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#7C52DC] dark:text-[#9670F5]" />
                      </div>
                      <div className="mt-1 text-[11px] text-[#666474] dark:text-[#9492A2] truncate">
                        {src.uri}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {researchHistory.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold text-[#666474] dark:text-[#9492A2]">
              Recent Research Reports
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {researchHistory.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setQuery(item.title);
                    setOutput(String(item.metadata.fullReport || item.summary));
                    setSources((item.metadata.sources as Citation[]) || []);
                  }}
                  className="text-start p-3.5 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] hover:border-[#7C52DC] dark:hover:border-[#9670F5] transition-colors duration-150"
                >
                  <div className="text-sm font-medium text-[#14131A] dark:text-[#F2F2F6] truncate">
                    {item.title}
                  </div>
                  <div className="mt-1 text-xs text-[#666474] dark:text-[#9492A2] line-clamp-2">
                    {item.summary}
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
