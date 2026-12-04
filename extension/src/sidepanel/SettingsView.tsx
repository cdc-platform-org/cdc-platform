/**
 * Settings: voice narration, the CDC sign-in for the help chat, and (folded away) a manual API
 * address + token for developers. "Sign in with CDC" opens the website's /office-tutor/connect page;
 * the token comes back through the connect content script (shared/cdc.ts) — nothing to paste.
 * A manual API address asks the browser for access to that ONE origin (optional host permission).
 */
import { useEffect, useState } from 'react';
import { CircleCheck, KeyRound, LogIn, LogOut, Save, Server, Volume2 } from 'lucide-react';
import type { Lang } from '../lessons/types';
import { saveSettings, type Settings } from '../shared/storage';
import { send } from '../shared/messages';
import { chatEndpoint } from '../chat/client';
import { CONNECT_URL, isDeviceToken } from '../shared/cdc';
import { s } from './strings';

export function SettingsView({ settings, lang }: { settings: Settings; lang: Lang }) {
  const [base, setBase] = useState(settings.apiBaseUrl);
  // The stored token is never shown back in the form.
  const [token, setToken] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const signedIn = settings.apiToken.startsWith('ot_') && !!settings.apiBaseUrl;

  useEffect(() => {
    setBase(settings.apiBaseUrl);
    setToken('');
  }, [settings.apiBaseUrl, settings.apiToken]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const trimmed = base.trim();
    const tok = token.trim();
    // Only extension tokens (ot_...), never a full website session token.
    if (tok && !isDeviceToken(tok)) return setMsg(s('badToken', lang));
    // A stored sign-in token never follows the address to another server: changing the address
    // without typing a new token clears it; same address + empty field keeps it.
    const sameServer = trimmed.replace(/\/+$/, '') === settings.apiBaseUrl.replace(/\/+$/, '');
    const nextToken = tok || (sameServer ? settings.apiToken : '');
    if (trimmed) {
      if (!chatEndpoint(trimmed)) return setMsg(s('badUrl', lang));
      const origin = `${new URL(trimmed).origin}/*`;
      const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false);
      if (!granted) return setMsg(s('permissionDenied', lang));
    }
    await saveSettings({ apiBaseUrl: trimmed, apiToken: nextToken });
    setMsg(s('saved', lang));
  };

  return (
    <div className="settings">
      <label className="toggle">
        <Volume2 size={16} aria-hidden="true" />
        <span>{s('voice', lang)}</span>
        <input type="checkbox" checked={settings.voice} onChange={(e) => void saveSettings({ voice: e.target.checked })} />
      </label>

      <section className="account">
        {signedIn ? (
          <>
            <p className="note ok">
              <CircleCheck size={16} aria-hidden="true" /> {s('signedIn', lang)}
            </p>
            <button type="button" className="ghost" onClick={() => void send({ type: 'signOut' })}>
              <LogOut size={16} aria-hidden="true" /> {s('signOut', lang)}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="primary" onClick={() => void chrome.tabs.create({ url: CONNECT_URL })}>
              <LogIn size={16} aria-hidden="true" /> {s('signIn', lang)}
            </button>
            <p className="tiny">{s('signInHelp', lang)}</p>
          </>
        )}
      </section>

      <details className="advanced">
        <summary>{s('advanced', lang)}</summary>
        <form onSubmit={(e) => void save(e)}>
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
        </form>
      </details>
      {msg && <p className="note">{msg}</p>}
    </div>
  );
}
