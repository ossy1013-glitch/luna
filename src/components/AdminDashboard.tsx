import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { getAuthHeaders, listUsersForAdmin } from '../lib/firebase';
import type { UserProfile } from '../types/luna';

interface AdminOverviewData {
  adminEmail: string;
  uptimeSeconds: number;
  nodeVersion: string;
  geminiConfigured: boolean;
  rateLimitPerMinute: number;
  sandboxTimeoutMs: number;
  environment: string;
}

export function AdminDashboard() {
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/overview', { headers });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Access denied.');
        const userList = await listUsersForAdmin();
        if (active) {
          setOverview(data);
          setUsers(userList);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load owner console.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="space-y-2">
            <div className="h-6 w-52 luna-skeleton" />
            <div className="h-3.5 w-64 luna-skeleton" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-4 space-y-2"
              >
                <div className="h-3 w-24 luna-skeleton" />
                <div className="h-7 w-16 luna-skeleton" />
              </div>
            ))}
          </div>
          <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-5 space-y-3">
            <div className="h-4 w-36 luna-skeleton" />
            <div className="h-8 w-full luna-skeleton" />
            <div className="h-8 w-full luna-skeleton" />
            <div className="h-8 w-full luna-skeleton" />
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-red-500/10 p-5 text-sm text-red-500">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-6 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-[#7C52DC] dark:text-[#9670F5]" />
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#14131A] dark:text-[#F2F2F6]">
              Private Owner Console
            </h1>
            <p className="text-xs text-[#666474] dark:text-[#9492A2]">
              Verified Administrator: {overview?.adminEmail}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            { label: 'Registered Users', value: String(users.length) },
            { label: 'Server Uptime', value: `${overview?.uptimeSeconds || 0}s` },
            { label: 'Rate Limit', value: `${overview?.rateLimitPerMinute || 90}/min` },
            { label: 'Sandbox Timeout', value: `${overview?.sandboxTimeoutMs || 1500}ms` },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-4"
            >
              <div className="text-xs text-[#666474] dark:text-[#9492A2]">{stat.label}</div>
              <div className="mt-1 font-display text-2xl font-semibold text-[#14131A] dark:text-[#F2F2F6] tabular-nums">
                {stat.value}
              </div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#E6E5EE] dark:border-[#2A2A34] font-display text-sm font-semibold text-[#14131A] dark:text-[#F2F2F6]">
            Workspace Users
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F7F7F9] dark:bg-[#202027] text-[#666474] dark:text-[#9492A2]">
                <tr>
                  <th className="px-4 py-2.5 text-start font-medium">Name</th>
                  <th className="px-4 py-2.5 text-start font-medium">Email</th>
                  <th className="px-4 py-2.5 text-start font-medium">Role</th>
                  <th className="px-4 py-2.5 text-start font-medium">Language</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.uid} className="border-t border-[#E6E5EE] dark:border-[#2A2A34]">
                    <td className="px-4 py-2.5 font-medium text-[#14131A] dark:text-[#F2F2F6]">
                      {u.displayName}
                    </td>
                    <td className="px-4 py-2.5 text-[#666474] dark:text-[#9492A2]">{u.email}</td>
                    <td className="px-4 py-2.5 text-[#14131A] dark:text-[#F2F2F6]">{u.role}</td>
                    <td className="px-4 py-2.5 text-[#666474] dark:text-[#9492A2]">
                      {u.preferences?.language || 'en'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
