import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { LANGUAGES } from '../i18n/translations';
import type { LanguageCode, ThemeMode, UserPreferences, UserProfile } from '../types/luna';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  preferences: UserPreferences;
  user: UserProfile | null;
  onUpdatePreferences: (prefs: UserPreferences, displayName?: string) => Promise<void>;
  onExportAllData: () => void;
  onClearLocalConversations: () => void;
}

export function SettingsModal({
  open,
  onClose,
  preferences,
  user,
  onUpdatePreferences,
  onExportAllData,
  onClearLocalConversations,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<UserPreferences>(preferences);
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onUpdatePreferences(draft, displayName);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E4E1EE] dark:border-[#292936] bg-white dark:bg-[#111116] p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-[#E4E1EE] dark:border-[#292936]">
          <h2 className="font-display text-lg font-semibold">Settings & Personalization</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#777386] hover:bg-[#F1EFF6] dark:hover:bg-[#191922]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user && (
          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
              Display Name
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
              Theme
            </label>
            <select
              value={draft.theme}
              onChange={(e) => setDraft({ ...draft, theme: e.target.value as ThemeMode })}
              className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm"
            >
              <option value="system">System Preference</option>
              <option value="dark">Dark Mode (Midnight)</option>
              <option value="light">Light Mode</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
              Interface & Response Language
            </label>
            <select
              value={draft.language}
              onChange={(e) => setDraft({ ...draft, language: e.target.value as LanguageCode })}
              className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeLabel} ({lang.label})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
              Default Model
            </label>
            <select
              value={draft.defaultModel}
              onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm"
            >
              <option value="gemini-4-hydrogen">LUNA Hydrogen (Balanced & Deep)</option>
              <option value="gemini-3.1-flash-lite">LUNA Swift (Fastest)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
              Response Style
            </label>
            <select
              value={draft.responseStyle}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  responseStyle: e.target.value as UserPreferences['responseStyle'],
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm"
            >
              <option value="balanced">Balanced</option>
              <option value="concise">Concise</option>
              <option value="detailed">Detailed</option>
              <option value="technical">Technical</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#777386] dark:text-[#92909F] mb-1.5">
              Voice Persona
            </label>
            <select
              value={draft.voiceName}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  voiceName: e.target.value as UserPreferences['voiceName'],
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] bg-[#FAF9FC] dark:bg-[#191922] text-sm"
            >
              <option value="Kore">Kore</option>
              <option value="Puck">Puck</option>
              <option value="Charon">Charon</option>
              <option value="Fenrir">Fenrir</option>
              <option value="Zephyr">Zephyr</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-5">
            <span className="text-xs font-medium">Workspace Notifications</span>
            <input
              type="checkbox"
              checked={draft.notificationsEnabled}
              onChange={(e) => setDraft({ ...draft, notificationsEnabled: e.target.checked })}
              className="accent-[#8057DC] w-4 h-4"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#E4E1EE] dark:border-[#292936] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportAllData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E4E1EE] dark:border-[#292936] text-xs font-medium hover:border-[#8057DC]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export My Data</span>
            </button>
            <button
              type="button"
              onClick={onClearLocalConversations}
              className="px-3 py-2 rounded-xl border border-red-500/30 text-red-500 text-xs font-medium hover:bg-red-500/10"
            >
              Clear Guest History
            </button>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#8057DC] dark:bg-[#9670F5] text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </div>
      </div>
    </div>
  );
}
