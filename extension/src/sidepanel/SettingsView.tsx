/**
 * Settings: voice narration toggle and the optional CDC API connection for the help chat.
 * Saving an API address asks the browser for access to that ONE origin (optional host
 * permission) — the extension holds no broad network access by default.
 */
import { useEffect, useState } from 'react';
import { KeyRound, Save, Server, Volume2 } from 'lucide-react';
import type { Lang } from '../lessons/types';
import { saveSettings, type Settings } from '../shared/storage';
import { chatEndpoint } from '../chat/client';
import { s } from './strings';

export function SettingsView({ settings, lang }: { settings: Settings; lang: Lang }) {
  const [base, setBase] = useState(settings.apiBaseUrl);
  const [token, setToken] = useState(settings.apiToken);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setBase(settings.apiBaseUrl);
    setToken(settings.apiToken);
  }, [settings.apiBaseUrl, settings.apiToken]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const trimmed = base.trim();
    if (trimmed) {
      if (!chatEndpoint(trimmed)) return setMsg(s('badUrl', lang));
      const origin = `${new URL(trimmed).origin}/*`;
      const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false);
      if (!granted) return setMsg(s('permissionDenied', lang));
    }
    await saveSettings({ apiBaseUrl: trimmed, apiToken: token.trim() });
    setMsg(s('saved', lang));
  };

  return (
    <form className="settings" onSubmit={(e) => void save(e)}>
      <label className="toggle">
        <Volume2 size={16} aria-hidden="true" />
        <span>{s('voice', lang)}</span>
        <input type="checkbox" checked={settings.voice} onChange={(e) => void saveSettings({ voice: e.target.checked })} />
      </label>

      <label className="field">
        <span>
          <Server size={14} aria-hidden="true" /> {s('apiBase', lang)}
        </span>
        <input type="url" value={base} placeholder="https://" onChange={(e) => setBase(e.target.value)} />
      </label>
      <label className="field">
        <span>
          <KeyRound size={14} aria-hidden="true" /> {s('apiToken', lang)}
        </span>
        <input type="password" value={token} autoComplete="off" onChange={(e) => setToken(e.target.value)} />
      </label>
      <p className="tiny">{s('apiHelp', lang)}</p>
      <button type="submit" className="primary">
        <Save size={16} aria-hidden="true" /> {s('save', lang)}
      </button>
      {msg && <p className="note">{msg}</p>}
    </form>
  );
}
