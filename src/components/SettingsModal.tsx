import { useEffect, useState } from 'react';
import { Download, X } from 'lucide-react';
import { LANGUAGES, t } from '../i18n/translations';
import { LUNA_MODELS } from '../lib/models';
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

  useEffect(() => {
    if (open) {
      setDraft(preferences);
      setDisplayName(user?.displayName || '');
    }
  }, [open, preferences, user?.displayName]);

  if (!open) return null;

  // Live-preview the selected language immediately inside the Settings dialog
  const labels = t(draft.language);
  const isRtl = draft.language === 'ar';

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
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-white dark:bg-[#18181D] p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between pb-3 border-b border-[#E6E5EE] dark:border-[#2A2A34]">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#14131A] dark:text-[#F2F2F6]">
              {labels.settingsTitle}
            </h2>
            <p className="text-xs text-[#666474] dark:text-[#9492A2]">
              {labels.settingsSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={labels.closeSettings}
            className="p-1.5 rounded-[10px] text-[#666474] dark:text-[#9492A2] hover:bg-[#F1F0F6] dark:hover:bg-[#202027] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user && (
          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              {labels.displayName}
            </label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-sm focus:outline-none focus:border-[#7C52DC] dark:focus:border-[#9670F5]"
            />
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              {labels.theme}
            </label>
            <select
              value={draft.theme}
              onChange={(e) => setDraft({ ...draft, theme: e.target.value as ThemeMode })}
              className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-sm"
            >
              <option value="system">{labels.themeSystem}</option>
              <option value="dark">{labels.themeDark}</option>
              <option value="light">{labels.themeLight}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              {labels.languageLabel}
            </label>
            <select
              value={draft.language}
              onChange={(e) => setDraft({ ...draft, language: e.target.value as LanguageCode })}
              className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-sm"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.nativeLabel} ({lang.label})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              {labels.defaultModel}
            </label>
            <select
              value={draft.defaultModel}
              onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-sm"
            >
              {LUNA_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label} ({m.tier})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              {labels.responseStyle}
            </label>
            <select
              value={draft.responseStyle}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  responseStyle: e.target.value as UserPreferences['responseStyle'],
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-sm"
            >
              <option value="balanced">{labels.styleBalanced}</option>
              <option value="concise">{labels.styleConcise}</option>
              <option value="detailed">{labels.styleDetailed}</option>
              <option value="technical">{labels.styleTechnical}</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#666474] dark:text-[#9492A2] mb-1.5">
              {labels.voicePersona}
            </label>
            <select
              value={draft.voiceName}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  voiceName: e.target.value as UserPreferences['voiceName'],
                })
              }
              className="w-full px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] bg-[#F7F7F9] dark:bg-[#121215] text-sm"
            >
              <option value="Kore">Kore</option>
              <option value="Puck">Puck</option>
              <option value="Charon">Charon</option>
              <option value="Fenrir">Fenrir</option>
              <option value="Zephyr">Zephyr</option>
            </select>
          </div>

          <div className="flex items-center justify-between pt-5">
            <span className="text-xs font-medium">{labels.notifications}</span>
            <input
              type="checkbox"
              checked={draft.notificationsEnabled}
              onChange={(e) => setDraft({ ...draft, notificationsEnabled: e.target.checked })}
              className="accent-[#7C52DC] w-4 h-4"
            />
          </div>
        </div>

        <div className="pt-3 border-t border-[#E6E5EE] dark:border-[#2A2A34] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onExportAllData}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E6E5EE] dark:border-[#2A2A34] text-xs font-medium hover:border-[#7C52DC] transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{labels.exportMyData}</span>
            </button>
            <button
              type="button"
              onClick={onClearLocalConversations}
              className="px-3 py-2 rounded-xl border border-red-500/30 text-red-500 text-xs font-medium hover:bg-red-500/10 transition-colors"
            >
              {labels.clearGuestHistory}
            </button>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-[#7C52DC] hover:bg-[#6B42CB] dark:bg-[#9670F5] dark:hover:bg-[#A483F8] text-white text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {saving ? labels.saving : labels.savePreferences}
          </button>
        </div>
      </div>
    </div>
  );
}
