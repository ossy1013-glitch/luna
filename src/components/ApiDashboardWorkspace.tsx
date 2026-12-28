import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  ExternalLink,
  KeyRound,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import type { UserProfile } from '../types/luna';

interface ApiKeyRow {
  id: number;
  name: string;
  keyPrefix: string;
  scopes: string[];
  isActive: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

interface UsageLogRow {
  id: number;
  endpoint: string;
  method: string;
  modelUsed: string | null;
  statusCode: number;
  latencyMs: number;
  createdAt: string;
}

interface ApiDashboardWorkspaceProps {
  user: UserProfile | null;
  onRequireAuth: () => void;
}

export function ApiDashboardWorkspace({ user, onRequireAuth }: ApiDashboardWorkspaceProps) {
  const [health, setHealth] = useState<{ ok: boolean; databaseConfigured: boolean; providersConfigured: string[] } | null>(null);
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdRawKey, setCreatedRawKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [usageSummary, setUsageSummary] = useState<{ totalRequests: number; avgLatencyMs: number; errorCount: number }>({
    totalRequests: 0,
    avgLatencyMs: 0,
    errorCount: 0,
  });
  const [recentLogs, setRecentLogs] = useState<UsageLogRow[]>([]);
  const [loadingKeys, setLoadingKeys] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [snippetLang, setSnippetLang] = useState<'curl' | 'js' | 'python'>('curl');

  const loadHealth = () => {
    fetch('/api/v1/health')
      .then((r) => r.json())
      .then((d) => setHealth(d))
      .catch(() => {});
  };

  const loadAccountApiData = useCallback(async () => {
    if (!auth.currentUser) return;
    setLoadingKeys(true);
    setError('');
    try {
      const token = await auth.currentUser.getIdToken();
      const headers = { Authorization: `Bearer ${token}` };
      const [keysRes, usageRes] = await Promise.all([
        fetch('/api/v1/keys', { headers }),
        fetch('/api/v1/usage', { headers }),
      ]);
      if (keysRes.ok) {
        const kd = await keysRes.json();
        setKeys(Array.isArray(kd.keys) ? kd.keys : []);
      }
      if (usageRes.ok) {
        const ud = await usageRes.json();
        if (ud.summary) setUsageSummary(ud.summary);
        setRecentLogs(Array.isArray(ud.recent) ? ud.recent : []);
      }
    } catch {
      setError('Could not load API keys right now.');
    } finally {
      setLoadingKeys(false);
    }
  }, []);

  useEffect(() => {
    loadHealth();
  }, []);

  useEffect(() => {
    if (user) {
      void loadAccountApiData();
    } else {
      setKeys([]);
      setRecentLogs([]);
    }
  }, [user, loadAccountApiData]);

  const handleCreateKey = async () => {
    if (!newKeyName.trim() || !auth.currentUser || creating) return;
    setCreating(true);
    setError('');
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch('/api/v1/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: newKeyName.trim(), scopes: ['all'] }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create API key.');
      setCreatedRawKey(data.rawKey);
      setNewKeyName('');
      await loadAccountApiData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create API key.');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: number) => {
    if (!auth.currentUser) return;
    try {
      const token = await auth.currentUser.getIdToken();
      const res = await fetch(`/api/v1/keys/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        await loadAccountApiData();
      }
    } catch {
      setError('Failed to revoke key.');
    }
  };

  const copyText = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://your-domain.com';
  const snippets = {
    curl: `curl -X POST "${baseUrl}/api/v1/chat" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: da_live_YOUR_KEY" \\
  -d '{"model":"gemini-3.1-flash-lite","message":"Summarize REST API best practices"}'`,
    js: `const res = await fetch("${baseUrl}/api/v1/compare", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": "da_live_YOUR_KEY",
  },
  body: JSON.stringify({
    prompt: "Compare PostgreSQL vs SQLite",
    models: ["gemini-3.1-flash-lite", "openai/gpt-oss-20b"],
  }),
});
const data = await res.json();`,
    python: `import requests

r = requests.post(
    "${baseUrl}/api/v1/documents/pdf",
    headers={"X-API-Key": "da_live_YOUR_KEY"},
    json={"prompt": "Q3 Engineering Architecture Summary"},
)
open("report.pdf", "wb").write(r.content)`,
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#FFFFFF] dark:bg-[#0D0E11] text-[#111827] dark:text-[#F1F3F5]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] dark:border-white/[0.08] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B5CE6]/15 text-[#3B5CE6] dark:text-[#7BA0FF] flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">API Dashboard & Keys</h1>
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Manage scoped platform API keys, monitor usage logs, and inspect interactive OpenAPI docs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/api/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-xs font-medium"
            >
              Swagger UI <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href="/api/openapi.json"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-white/[0.1] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/[0.06]"
            >
              OpenAPI JSON
            </a>
          </div>
        </div>

        {/* Status Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4">
            <div className="text-[11px] text-[#6B7280]">API Status</div>
            <div className="text-lg font-semibold mt-1 text-emerald-600 dark:text-emerald-400">
              {health?.ok ? 'Operational' : 'Checking...'}
            </div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4">
            <div className="text-[11px] text-[#6B7280]">PostgreSQL</div>
            <div className="text-lg font-semibold mt-1">
              {health?.databaseConfigured ? 'Connected' : 'Pending'}
            </div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4">
            <div className="text-[11px] text-[#6B7280]">Your Requests</div>
            <div className="text-lg font-semibold mt-1">{usageSummary.totalRequests.toLocaleString()}</div>
          </div>
          <div className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4">
            <div className="text-[11px] text-[#6B7280]">Avg Latency</div>
            <div className="text-lg font-semibold mt-1">{usageSummary.avgLatencyMs}ms</div>
          </div>
        </div>

        {/* Keys Management */}
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Platform API Keys</h2>
            {user && (
              <button
                type="button"
                onClick={() => void loadAccountApiData()}
                className="p-1.5 rounded-lg hover:bg-black/5 dark:hover:bg-white/[0.06]"
                aria-label="Refresh keys"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingKeys ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          {!user ? (
            <div className="py-8 text-center space-y-3">
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Sign in with your account to create, copy, and revoke hashed API keys (`da_live_...`).
              </p>
              <button
                type="button"
                onClick={onRequireAuth}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#3B5CE6] text-white text-xs font-medium"
              >
                <LogIn className="w-3.5 h-3.5" /> Sign In
              </button>
            </div>
          ) : (
            <>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  placeholder="Key label (e.g. Production Backend)"
                  className="flex-1 rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-3.5 py-2 text-sm focus:outline-none focus:border-[#3B5CE6]"
                />
                <button
                  type="button"
                  disabled={creating || !newKeyName.trim()}
                  onClick={() => void handleCreateKey()}
                  className="px-4 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  Create Key
                </button>
              </div>

              {createdRawKey && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 space-y-2">
                  <div className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                    Copy this API key now. Only a SHA-256 hash is stored, so it will not be displayed again.
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono bg-black/10 dark:bg-black/30 rounded px-2.5 py-1.5 break-all">
                      {createdRawKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(createdRawKey, 'raw')}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium inline-flex items-center gap-1"
                    >
                      {copiedId === 'raw' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy
                    </button>
                  </div>
                </div>
              )}

              {error && <div className="text-xs text-red-500">{error}</div>}

              <div className="divide-y divide-[#E5E7EB] dark:divide-white/[0.06] border border-[#E5E7EB] dark:border-white/[0.08] rounded-xl overflow-hidden">
                {keys.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#6B7280]">No API keys created yet.</div>
                ) : (
                  keys.map((k) => (
                    <div key={k.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{k.name}</div>
                        <div className="font-mono text-[11px] text-[#6B7280]">{k.keyPrefix}</div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          className={`text-[10px] uppercase font-medium px-2 py-0.5 rounded ${
                            k.isActive
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-red-500/15 text-red-500'
                          }`}
                        >
                          {k.isActive ? 'Active' : 'Revoked'}
                        </span>
                        {k.isActive && (
                          <button
                            type="button"
                            onClick={() => void handleRevoke(k.id)}
                            className="p-1.5 rounded-lg text-[#6B7280] hover:text-red-500 hover:bg-red-500/10"
                            title="Revoke key"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>

        {/* Code Snippets */}
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold inline-flex items-center gap-2">
              <Code2 className="w-4 h-4 text-[#3B5CE6]" /> Quickstart Examples
            </h2>
            <div className="flex gap-1">
              {(['curl', 'js', 'python'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setSnippetLang(lang)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium uppercase ${
                    snippetLang === lang
                      ? 'bg-[#3B5CE6] text-white'
                      : 'text-[#6B7280] hover:bg-black/5 dark:hover:bg-white/[0.06]'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          </div>
          <div className="relative">
            <pre className="rounded-xl bg-[#0F1117] text-[#E5E7EB] p-4 text-xs font-mono overflow-x-auto leading-relaxed">
              {snippets[snippetLang]}
            </pre>
            <button
              type="button"
              onClick={() => copyText(snippets[snippetLang], 'snippet')}
              className="absolute top-2.5 end-2.5 p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
              aria-label="Copy code"
            >
              {copiedId === 'snippet' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Recent Usage Log */}
        {recentLogs.length > 0 && (
          <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] overflow-x-auto">
            <div className="px-4 py-3 border-b border-[#E5E7EB] dark:border-white/[0.08] text-sm font-semibold">
              Recent API Requests
            </div>
            <table className="w-full text-xs text-start">
              <thead className="text-[#6B7280] border-b border-[#E5E7EB] dark:border-white/[0.06]">
                <tr>
                  <th className="py-2 px-4 text-start">Method</th>
                  <th className="py-2 px-4 text-start">Endpoint</th>
                  <th className="py-2 px-4 text-start">Model</th>
                  <th className="py-2 px-4 text-end">Status</th>
                  <th className="py-2 px-4 text-end">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E7EB] dark:divide-white/[0.05]">
                {recentLogs.slice(0, 20).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-4 font-mono">{log.method}</td>
                    <td className="py-2 px-4 font-mono">{log.endpoint}</td>
                    <td className="py-2 px-4 font-mono text-[#6B7280]">{log.modelUsed || '—'}</td>
                    <td className="py-2 px-4 text-end">{log.statusCode}</td>
                    <td className="py-2 px-4 text-end">{log.latencyMs}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
