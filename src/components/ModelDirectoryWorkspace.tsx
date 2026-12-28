import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  MessageSquare,
  Scale,
  Search,
} from 'lucide-react';
import type { WorkspaceMode } from '../types/luna';

interface ModelEntry {
  id: string;
  name: string;
  provider: string;
  description: string;
  tier: 'standard' | 'pro' | 'image';
  contextWindow: number;
  capabilities: string[];
  configured: boolean;
  requiresCredentials: string | null;
}

interface ProviderEntry {
  id: string;
  name: string;
  configured: boolean;
  keyCount: number;
  envHint: string;
  capabilities: string[];
  description: string;
}

interface ModelDirectoryWorkspaceProps {
  onUseModelInChat: (modelId: string) => void;
  onSwitchMode: (mode: WorkspaceMode) => void;
}

export function ModelDirectoryWorkspace({
  onUseModelInChat,
  onSwitchMode,
}: ModelDirectoryWorkspaceProps) {
  const [models, setModels] = useState<ModelEntry[]>([]);
  const [providers, setProviders] = useState<ProviderEntry[]>([]);
  const [query, setQuery] = useState('');
  const [capabilityFilter, setCapabilityFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch('/api/v1/models')
      .then((r) => r.json())
      .then((data) => {
        setModels(Array.isArray(data.models) ? data.models : []);
        setProviders(Array.isArray(data.providers) ? data.providers : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (capabilityFilter !== 'all' && !m.capabilities.includes(capabilityFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [models, query, capabilityFilter]);

  const capabilities = ['all', 'chat', 'vision', 'thinking', 'coding', 'search', 'image_gen', 'image_edit'];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#FFFFFF] dark:bg-[#0D0E11] text-[#111827] dark:text-[#F1F3F5]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] dark:border-white/[0.08] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B5CE6]/15 text-[#3B5CE6] dark:text-[#7BA0FF] flex items-center justify-center">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">AI Model Directory</h1>
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Unified catalog across Google Gemini and Groq with live server credential checks
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSwitchMode('arena')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-xs font-medium"
          >
            <Scale className="w-3.5 h-3.5" /> Compare in Arena
          </button>
        </div>

        {/* Providers Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {providers.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{p.name}</span>
                {p.configured ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                    <AlertCircle className="w-3.5 h-3.5" /> Key needed
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6] leading-relaxed">
                {p.description}
              </p>
              {!p.configured && (
                <div className="text-[10px] font-mono text-[#6B7280] dark:text-[#9AA0A6]">
                  Env: {p.envHint}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Search & Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 absolute start-3 top-2.5 text-[#6B7280]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models or providers..."
              className="w-full ps-9 pe-3 py-2 rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#15171C] text-sm focus:outline-none focus:border-[#3B5CE6]"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {capabilities.map((cap) => (
              <button
                key={cap}
                type="button"
                onClick={() => setCapabilityFilter(cap)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                  capabilityFilter === cap
                    ? 'bg-[#3B5CE6] border-[#3B5CE6] text-white'
                    : 'border-[#E5E7EB] dark:border-white/[0.08] text-[#4B5563] dark:text-[#9AA0A6] hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                {cap === 'all' ? 'All' : cap.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {/* Models Grid */}
        {loading ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">Loading model directory...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((m) => (
              <div
                key={m.id}
                className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate">{m.name}</h3>
                    <div className="text-[11px] font-mono text-[#6B7280] dark:text-[#9AA0A6] truncate">
                      {m.id}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-medium uppercase px-2 py-0.5 rounded shrink-0 ${
                      m.configured
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {m.configured ? 'Live' : 'Unconfigured'}
                  </span>
                </div>

                <p className="text-xs text-[#4B5563] dark:text-[#B5B9C2] leading-relaxed flex-1">
                  {m.description}
                </p>

                <div className="flex items-center justify-between text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                  <span className="uppercase">{m.provider}</span>
                  <span>{(m.contextWindow / 1000).toLocaleString()}K ctx</span>
                </div>

                <div className="flex flex-wrap gap-1">
                  {m.capabilities.map((c) => (
                    <span
                      key={c}
                      className="text-[10px] px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/[0.07] text-[#4B5563] dark:text-[#C5C8CE]"
                    >
                      {c.replace('_', ' ')}
                    </span>
                  ))}
                </div>

                <div className="pt-1 flex gap-2">
                  {m.tier === 'image' ? (
                    <button
                      type="button"
                      onClick={() => onSwitchMode('images')}
                      className="flex-1 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-xs font-medium"
                    >
                      Open Image Studio
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onUseModelInChat(m.id)}
                        className="flex-1 py-2 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <MessageSquare className="w-3.5 h-3.5" /> Chat
                      </button>
                      <button
                        type="button"
                        onClick={() => onSwitchMode('arena')}
                        className="px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-white/[0.1] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/[0.06]"
                      >
                        Compare
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
