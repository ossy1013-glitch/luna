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
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#17151F] dark:text-[#F7F6FA]">
            Deep Research Agent
          </h1>
          <p className="text-sm text-[#777386] dark:text-[#92909F]">
            Live web discovery, source comparison, claim verification, and structured cited reports.
          </p>
        </div>

        <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#F1EFF6] dark:bg-[#191922] rounded-xl w-fit">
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
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-white dark:bg-[#111116] text-[#17151F] dark:text-[#F7F6FA] shadow-xs'
                    : 'text-[#777386] dark:text-[#92909F] hover:text-[#17151F] dark:hover:text-[#F7F6FA]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute start-3.5 top-3 text-[#777386] dark:text-[#92909F]" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleRunResearch()}
                placeholder="Enter a research topic, market question, or technical comparison..."
                className="w-full ps-10 pe-4 py-2.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm text-[#17151F] dark:text-[#F7F6FA] focus:outline-none focus:border-[#8057DC]"
              />
            </div>
            <button
              type="button"
              onClick={handleRunResearch}
              disabled={loading || !query.trim()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-sm font-medium hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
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
            className="w-full px-3.5 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-xs text-[#17151F] dark:text-[#F7F6FA] focus:outline-none focus:border-[#8057DC]"
          />

          {stage && (
            <div className="text-xs text-[#777386] dark:text-[#92909F] flex items-center gap-2">
              {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#8057DC] dark:text-[#9670F5]" />}
              <span>{stage}</span>
            </div>
          )}

          {error && (
            <div className="text-xs text-red-500 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
              {error}
            </div>
          )}
        </div>

        {(output || sources.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-start">
            <div className="lg:col-span-2 rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E4E1EE] dark:border-[#292936]">
                <h2 className="font-display text-base font-semibold">Research Output</h2>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium hover:border-[#8057DC]"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export PDF</span>
                </button>
              </div>
              <MarkdownRenderer content={output} />
            </div>

            <div className="rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-[#17151F] dark:text-[#F7F6FA]">
                Verified Web Sources ({sources.length})
              </h3>
              {sources.length === 0 ? (
                <p className="text-xs text-[#777386] dark:text-[#92909F]">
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
                      className="block p-2.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] hover:border-[#8057DC] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-medium text-[#17151F] dark:text-[#F7F6FA] line-clamp-2">
                          {src.title}
                        </span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#8057DC] dark:text-[#9670F5]" />
                      </div>
                      <div className="mt-1 text-[11px] text-[#777386] dark:text-[#92909F] truncate">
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
            <h3 className="text-xs font-semibold text-[#777386] dark:text-[#92909F]">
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
                  className="text-start p-3.5 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] hover:border-[#8057DC] transition-colors"
                >
                  <div className="text-sm font-medium truncate">{item.title}</div>
                  <div className="mt-1 text-xs text-[#777386] dark:text-[#92909F] line-clamp-2">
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
