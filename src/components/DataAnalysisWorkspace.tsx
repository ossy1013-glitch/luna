import { useRef, useState } from 'react';
import {
  BarChart3,
  Download,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react';
import { auth } from '../lib/firebase';

interface ColumnSummary {
  name: string;
  type: string;
  count: number;
  missing: number;
  unique: number;
  min?: number;
  max?: number;
  mean?: number;
  median?: number;
  stdDev?: number;
}

interface AnalysisResponse {
  rowCount: number;
  columnCount: number;
  columns: ColumnSummary[];
  correlations: Array<{ colA: string; colB: string; r: number }>;
  outliers: Array<{ column: string; rowIndex: number; value: number; zScore: number }>;
  charts: Array<{ title: string; type: 'bar' | 'line'; labels: string[]; values: number[]; unit?: string }>;
  insights: string;
  modelUsed?: string;
}

const SAMPLE_CSV = `month,region,revenue,orders,satisfaction
Jan,North,42000,310,4.5
Feb,North,45500,340,4.6
Mar,South,38000,295,4.2
Apr,East,51200,402,4.7
May,West,49800,388,4.4
Jun,North,62400,470,4.8
Jul,South,41000,320,4.3
Aug,East,89000,690,4.9`;

export function DataAnalysisWorkspace() {
  const [rawData, setRawData] = useState(SAMPLE_CSV);
  const [question, setQuestion] = useState('Highlight top revenue trends, correlations, and anomalies.');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<AnalysisResponse | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = (file?: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawData(reader.result.slice(0, 200000));
        setError('');
      }
    };
    reader.readAsText(file);
  };

  const runAnalysis = async () => {
    if (!rawData.trim() || loading) return;
    setLoading(true);
    setError('');
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token) headers.Authorization = `Bearer ${token}`;
      } catch {
        // optional
      }
      const res = await fetch('/api/v1/data/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({ data: rawData, question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setReport(data as AnalysisResponse);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const downloadJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `data-analysis-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#FFFFFF] dark:bg-[#0D0E11] text-[#111827] dark:text-[#F1F3F5]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] dark:border-white/[0.08] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B5CE6]/15 text-[#3B5CE6] dark:text-[#7BA0FF] flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Data Analysis Studio</h1>
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Upload or paste CSV, TSV, or JSON for real statistical profiling, correlations, outlier detection, and charts
              </p>
            </div>
          </div>
          {report && (
            <button
              type="button"
              onClick={downloadJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-white/[0.1] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/[0.05]"
            >
              <Download className="w-3.5 h-3.5" /> Export JSON
            </button>
          )}
        </div>

        {/* Input Panel */}
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#4B5563] dark:text-[#B5B9C2]">
              Dataset (CSV / TSV / JSON)
            </span>
            <div>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.tsv,.json,.txt"
                className="hidden"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D1D5DB] dark:border-white/[0.12] text-xs hover:border-[#3B5CE6]"
              >
                <Upload className="w-3.5 h-3.5" /> Upload file
              </button>
            </div>
          </div>

          <textarea
            rows={7}
            value={rawData}
            onChange={(e) => setRawData(e.target.value)}
            className="w-full font-mono text-xs rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] p-3 focus:outline-none focus:border-[#3B5CE6]"
          />

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Optional question to guide AI insights..."
              className="flex-1 min-w-[220px] rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-3.5 py-2 text-sm focus:outline-none focus:border-[#3B5CE6]"
            />
            <button
              type="button"
              disabled={loading || !rawData.trim()}
              onClick={() => void runAnalysis()}
              className="px-5 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              Analyze Dataset
            </button>
          </div>
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
              {error}
            </div>
          )}
        </div>

        {/* Results */}
        {report && (
          <div className="space-y-6">
            {/* KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Rows', value: report.rowCount.toLocaleString() },
                { label: 'Columns', value: report.columnCount.toLocaleString() },
                { label: 'Correlations', value: report.correlations.length.toLocaleString() },
                { label: 'Outliers', value: report.outliers.length.toLocaleString() },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4"
                >
                  <div className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">{kpi.label}</div>
                  <div className="text-2xl font-semibold mt-1">{kpi.value}</div>
                </div>
              ))}
            </div>

            {/* AI Insights */}
            <div className="rounded-2xl border border-[#3B5CE6]/30 bg-[#3B5CE6]/5 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Grounded Insights</h2>
                {report.modelUsed && (
                  <span className="text-[10px] font-mono text-[#6B7280]">{report.modelUsed}</span>
                )}
              </div>
              <div className="text-sm whitespace-pre-wrap leading-relaxed">{report.insights}</div>
            </div>

            {/* Charts */}
            {report.charts.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {report.charts.map((chart) => {
                  const maxVal = Math.max(...chart.values, 1);
                  return (
                    <div
                      key={chart.title}
                      className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4 space-y-3"
                    >
                      <h3 className="text-sm font-semibold">{chart.title}</h3>
                      <div className="space-y-2">
                        {chart.labels.map((label, idx) => {
                          const val = chart.values[idx] ?? 0;
                          const pct = Math.max(2, Math.round((Math.abs(val) / maxVal) * 100));
                          return (
                            <div key={`${label}-${idx}`} className="flex items-center gap-3 text-xs">
                              <span className="w-24 truncate text-[#6B7280] dark:text-[#9AA0A6]">
                                {label}
                              </span>
                              <div className="flex-1 h-4 rounded bg-black/5 dark:bg-white/[0.06] overflow-hidden">
                                <div
                                  className="h-full bg-[#3B5CE6] rounded"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <span className="w-16 text-end font-mono">{val.toLocaleString()}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Column Stats Table */}
            <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] overflow-x-auto">
              <table className="w-full text-xs text-start">
                <thead className="border-b border-[#E5E7EB] dark:border-white/[0.08] text-[#6B7280] dark:text-[#9AA0A6]">
                  <tr>
                    <th className="py-2.5 px-4 text-start">Column</th>
                    <th className="py-2.5 px-4 text-start">Type</th>
                    <th className="py-2.5 px-4 text-end">Count</th>
                    <th className="py-2.5 px-4 text-end">Missing</th>
                    <th className="py-2.5 px-4 text-end">Min</th>
                    <th className="py-2.5 px-4 text-end">Max</th>
                    <th className="py-2.5 px-4 text-end">Mean</th>
                    <th className="py-2.5 px-4 text-end">Median</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] dark:divide-white/[0.06]">
                  {report.columns.map((c) => (
                    <tr key={c.name}>
                      <td className="py-2.5 px-4 font-medium">{c.name}</td>
                      <td className="py-2.5 px-4 uppercase text-[10px]">{c.type}</td>
                      <td className="py-2.5 px-4 text-end">{c.count}</td>
                      <td className="py-2.5 px-4 text-end">{c.missing}</td>
                      <td className="py-2.5 px-4 text-end font-mono">{c.min ?? '—'}</td>
                      <td className="py-2.5 px-4 text-end font-mono">{c.max ?? '—'}</td>
                      <td className="py-2.5 px-4 text-end font-mono">{c.mean ?? '—'}</td>
                      <td className="py-2.5 px-4 text-end font-mono">{c.median ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
