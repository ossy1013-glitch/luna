import { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Clock,
  EyeOff,
  Loader2,
  RefreshCw,
  Scale,
  Send,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { auth } from '../lib/firebase';

interface ArenaModelOption {
  id: string;
  name: string;
  provider: string;
  tier: string;
  configured: boolean;
}

interface BattleResponseSlot {
  slot: number;
  label: string;
  modelId: string | null;
  requestedModelId: string | null;
  provider: string | null;
  text: string;
  latencyMs: number;
  error?: string;
}

interface LeaderboardEntry {
  modelId: string;
  provider: string;
  displayName: string;
  eloRating: number;
  wins: number;
  losses: number;
  ties: number;
  totalBattles: number;
  avgLatencyMs: number;
  winRate: number;
}

export function ArenaWorkspace() {
  const [tab, setTab] = useState<'arena' | 'leaderboard'>('arena');
  const [models, setModels] = useState<ArenaModelOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [blindMode, setBlindMode] = useState(true);
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [voting, setVoting] = useState(false);
  const [error, setError] = useState('');
  const [battleId, setBattleId] = useState<string | null>(null);
  const [battlePrompt, setBattlePrompt] = useState('');
  const [responses, setResponses] = useState<BattleResponseSlot[]>([]);
  const [votedSide, setVotedSide] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<Array<{ slot: number; modelId: string; displayName: string; provider: string }>>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingBoard, setLoadingBoard] = useState(false);

  useEffect(() => {
    fetch('/api/v1/models')
      .then((r) => r.json())
      .then((data) => {
        const textModels = (data.models || []).filter((m: ArenaModelOption) => m.tier !== 'image');
        setModels(textModels);
        const ready = textModels.filter((m: ArenaModelOption) => m.configured).map((m: ArenaModelOption) => m.id);
        setSelectedIds(ready.slice(0, 2));
      })
      .catch(() => {});
  }, []);

  const loadLeaderboard = async () => {
    setLoadingBoard(true);
    try {
      const res = await fetch('/api/v1/leaderboard');
      const data = await res.json();
      setLeaderboard(Array.isArray(data.leaderboard) ? data.leaderboard : []);
    } catch {
      // keep existing
    } finally {
      setLoadingBoard(false);
    }
  };

  useEffect(() => {
    if (tab === 'leaderboard') {
      void loadLeaderboard();
    }
  }, [tab]);

  const toggleModel = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 2 ? prev.filter((x) => x !== id) : prev;
      }
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const getOptionalAuthHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    try {
      const token = await auth.currentUser?.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // guest battle allowed
    }
    return headers;
  };

  const runComparison = async () => {
    const trimmed = prompt.trim();
    if (!trimmed || loading) return;
    setLoading(true);
    setError('');
    setBattleId(null);
    setVotedSide(null);
    setRevealed([]);
    setResponses([]);

    try {
      const headers = await getOptionalAuthHeaders();
      const res = await fetch('/api/v1/compare', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          prompt: trimmed,
          blindMode,
          ...(blindMode ? {} : { models: selectedIds }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Comparison request failed.');
      setBattleId(data.battleId);
      setBattlePrompt(data.prompt);
      setResponses(Array.isArray(data.responses) ? data.responses : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setLoading(false);
    }
  };

  const submitVote = async (side: string) => {
    if (!battleId || voting || votedSide) return;
    setVoting(true);
    setError('');
    try {
      const headers = await getOptionalAuthHeaders();
      const res = await fetch(`/api/v1/compare/${encodeURIComponent(battleId)}/vote`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ votedSide: side }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Vote failed.');
      setVotedSide(side);
      if (Array.isArray(data.revealed)) setRevealed(data.revealed);
      if (Array.isArray(data.leaderboard)) setLeaderboard(data.leaderboard);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save vote.');
    } finally {
      setVoting(false);
    }
  };

  const samplePrompts = [
    'Compare microservices vs modular monoliths for a 12-person startup.',
    'Write a clean TypeScript debounce hook with cancellation support.',
    'Explain how transformers compute self-attention in plain language.',
  ];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 bg-[#FFFFFF] dark:bg-[#0D0E11] text-[#111827] dark:text-[#F1F3F5]">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E7EB] dark:border-white/[0.08] pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#3B5CE6]/15 text-[#3B5CE6] dark:text-[#7BA0FF] flex items-center justify-center">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Model Comparison Arena</h1>
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Side-by-side LLM evaluation, blind preference voting, and live Elo rankings
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl bg-[#F3F4F6] dark:bg-[#1B1D22] p-1 border border-[#E5E7EB] dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setTab('arena')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                tab === 'arena'
                  ? 'bg-white dark:bg-[#2A2D36] text-[#111827] dark:text-white shadow-sm'
                  : 'text-[#6B7280] dark:text-[#9AA0A6] hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Arena Battle
            </button>
            <button
              type="button"
              onClick={() => setTab('leaderboard')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                tab === 'leaderboard'
                  ? 'bg-white dark:bg-[#2A2D36] text-[#111827] dark:text-white shadow-sm'
                  : 'text-[#6B7280] dark:text-[#9AA0A6] hover:text-[#111827] dark:hover:text-white'
              }`}
            >
              <Trophy className="w-3.5 h-3.5" /> Leaderboard
            </button>
          </div>
        </div>

        {tab === 'arena' ? (
          <div className="space-y-5">
            {/* Controls Card */}
            <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setBlindMode((v) => !v)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                    blindMode
                      ? 'bg-[#3B5CE6] border-[#3B5CE6] text-white'
                      : 'bg-white dark:bg-[#1E2028] border-[#E5E7EB] dark:border-white/[0.1] text-[#374151] dark:text-[#D1D5DB]'
                  }`}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  Blind Mode {blindMode ? 'On (Random Pair)' : 'Off (Manual Selection)'}
                </button>

                <div className="flex flex-wrap gap-1.5">
                  {samplePrompts.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPrompt(s)}
                      className="text-[11px] px-2.5 py-1 rounded-md border border-[#E5E7EB] dark:border-white/[0.08] bg-white dark:bg-[#1B1D22] text-[#4B5563] dark:text-[#B5B9C2] hover:border-[#3B5CE6]/60 truncate max-w-[220px]"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {!blindMode && (
                <div className="flex flex-wrap gap-2">
                  {models.map((m) => {
                    const active = selectedIds.includes(m.id);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleModel(m.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          active
                            ? 'bg-[#3B5CE6]/15 border-[#3B5CE6] text-[#2563EB] dark:text-[#90B4FF]'
                            : 'bg-white dark:bg-[#1B1D22] border-[#E5E7EB] dark:border-white/[0.08] text-[#4B5563] dark:text-[#9AA0A6]'
                        }`}
                      >
                        {m.name}
                        <span className="ms-1.5 text-[10px] opacity-70 uppercase">{m.provider}</span>
                        {!m.configured && <span className="ms-1 text-[10px] text-amber-500">(key)</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex gap-2">
                <textarea
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                      void runComparison();
                    }
                  }}
                  rows={2}
                  placeholder="Enter a prompt to test across multiple models simultaneously..."
                  className="flex-1 resize-none rounded-xl border border-[#D1D5DB] dark:border-white/[0.1] bg-white dark:bg-[#1B1D22] px-3.5 py-2.5 text-sm focus:outline-none focus:border-[#3B5CE6]"
                />
                <button
                  type="button"
                  disabled={loading || !prompt.trim()}
                  onClick={() => void runComparison()}
                  className="px-4 py-2.5 rounded-xl bg-[#3B5CE6] hover:bg-[#496BF0] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-2 shrink-0"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Compare
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
                {error}
              </div>
            )}

            {/* Responses Grid */}
            {responses.length > 0 && (
              <div className="space-y-4">
                <div className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                  Prompt: <span className="text-[#111827] dark:text-white font-medium">{battlePrompt}</span>
                </div>

                <div
                  className={`grid gap-4 ${
                    responses.length >= 3 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 lg:grid-cols-2'
                  }`}
                >
                  {responses.map((slot) => {
                    const reveal = revealed.find((r) => r.slot === slot.slot);
                    const isWinner = votedSide === String(slot.slot);
                    return (
                      <div
                        key={slot.slot}
                        className={`rounded-2xl border p-4 flex flex-col gap-3 transition-colors ${
                          isWinner
                            ? 'border-emerald-500 bg-emerald-500/5'
                            : 'border-[#E5E7EB] dark:border-white/[0.08] bg-[#F8FAFC] dark:bg-[#15171C]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] dark:border-white/[0.06] pb-2.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-semibold truncate">
                              {reveal ? reveal.displayName : slot.label}
                            </span>
                            {(reveal?.provider || slot.provider) && (
                              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/[0.08] text-[#6B7280] dark:text-[#9AA0A6]">
                                {reveal?.provider || slot.provider}
                              </span>
                            )}
                            {isWinner && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            )}
                          </div>
                          <span className="text-[11px] text-[#6B7280] dark:text-[#9AA0A6] inline-flex items-center gap-1 shrink-0">
                            <Clock className="w-3 h-3" /> {(slot.latencyMs / 1000).toFixed(2)}s
                          </span>
                        </div>

                        <div className="text-sm leading-relaxed whitespace-pre-wrap flex-1 min-h-[140px] max-h-[420px] overflow-y-auto">
                          {slot.error ? (
                            <p className="text-xs text-red-500">{slot.error}</p>
                          ) : (
                            slot.text
                          )}
                        </div>

                        {!votedSide && !slot.error && (
                          <button
                            type="button"
                            disabled={voting}
                            onClick={() => void submitVote(String(slot.slot))}
                            className="w-full py-2 rounded-xl border border-[#3B5CE6]/40 bg-[#3B5CE6]/10 hover:bg-[#3B5CE6] hover:text-white text-[#2563EB] dark:text-[#8FB0FF] text-xs font-medium transition-colors"
                          >
                            Vote {reveal ? reveal.displayName : slot.label} is better
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  {!votedSide ? (
                    <button
                      type="button"
                      disabled={voting}
                      onClick={() => void submitVote('tie')}
                      className="px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-white/[0.12] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/[0.06]"
                    >
                      It&apos;s a Tie
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                      <Award className="w-4 h-4" />
                      Vote recorded and Elo leaderboard updated.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                Rankings update automatically from PostgreSQL after every arena vote (Elo K=24).
              </p>
              <button
                type="button"
                onClick={() => void loadLeaderboard()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] dark:border-white/[0.1] text-xs font-medium hover:bg-black/5 dark:hover:bg-white/[0.05]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingBoard ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="rounded-2xl border border-[#E5E7EB] dark:border-white/[0.08] overflow-x-auto bg-[#F8FAFC] dark:bg-[#15171C]">
              <table className="w-full text-sm text-start">
                <thead className="border-b border-[#E5E7EB] dark:border-white/[0.08] text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                  <tr>
                    <th className="py-3 px-4 text-start">#</th>
                    <th className="py-3 px-4 text-start">Model</th>
                    <th className="py-3 px-4 text-start">Provider</th>
                    <th className="py-3 px-4 text-end">Elo</th>
                    <th className="py-3 px-4 text-end">W / L / T</th>
                    <th className="py-3 px-4 text-end">Win Rate</th>
                    <th className="py-3 px-4 text-end">Avg Latency</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] dark:divide-white/[0.06]">
                  {leaderboard.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-xs text-[#6B7280] dark:text-[#9AA0A6]">
                        No voted battles yet. Run a comparison in the Arena tab and cast your vote to populate the leaderboard.
                      </td>
                    </tr>
                  ) : (
                    leaderboard.map((row, idx) => (
                      <tr key={row.modelId} className="hover:bg-black/[0.02] dark:hover:bg-white/[0.03]">
                        <td className="py-3 px-4 font-semibold">{idx + 1}</td>
                        <td className="py-3 px-4 font-medium">{row.displayName}</td>
                        <td className="py-3 px-4 uppercase text-[11px] text-[#6B7280] dark:text-[#9AA0A6]">
                          {row.provider}
                        </td>
                        <td className="py-3 px-4 text-end font-semibold text-[#3B5CE6] dark:text-[#7BA0FF]">
                          {row.eloRating}
                        </td>
                        <td className="py-3 px-4 text-end text-xs">
                          {row.wins} / {row.losses} / {row.ties}
                        </td>
                        <td className="py-3 px-4 text-end text-xs">{row.winRate}%</td>
                        <td className="py-3 px-4 text-end text-xs">
                          {(row.avgLatencyMs / 1000).toFixed(2)}s
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
