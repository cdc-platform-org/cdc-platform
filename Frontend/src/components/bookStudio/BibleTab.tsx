// Book Engine — Bible tab: edit the Story & Character Bible as validated JSON, save versions, lock/unlock parts (plan §9C).
// A structured form editor arrives later; this ships the versioning/lock rules the other modules depend on.
import { useCallback, useEffect, useState } from 'react';
import { BibleState, BibleVersionRow, getBible, listBibleVersions, lockBiblePart, saveBible, StudioProject } from '../../services/bookStudioService';
import { EngineCopy } from './engineCopy';
import { engineErrorMessage } from './engineUtils';

export default function BibleTab({ c, project }: { c: EngineCopy; project: StudioProject }) {
  const [state, setState] = useState<BibleState | null>(null);
  const [text, setText] = useState('');
  const [versions, setVersions] = useState<BibleVersionRow[]>([]);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [bible, history] = await Promise.all([getBible(project.id), listBibleVersions(project.id)]);
    setState(bible);
    setText(JSON.stringify(bible.bible, null, 2));
    setVersions(history);
  }, [project.id]);
  useEffect(() => { load().catch((e) => setMessage({ ok: false, text: engineErrorMessage(e, c) })); }, [load, c]);

  async function onSave() {
    if (!state) return;
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch { setMessage({ ok: false, text: c.invalidJson }); return; }
    setBusy(true);
    try {
      const res = await saveBible(project.id, parsed, state.version);
      setMessage({ ok: true, text: res.changed ? c.saved : c.unchanged });
      await load();
    } catch (e) {
      setMessage({ ok: false, text: engineErrorMessage(e, c) });
    } finally { setBusy(false); }
  }

  async function onLock(part: string, lock: boolean) {
    if (!lock && !window.confirm(c.unlockWarn)) return;
    try { await lockBiblePart(project.id, part, lock); await load(); } catch (e) { setMessage({ ok: false, text: engineErrorMessage(e, c) }); }
  }

  const characters = ((state?.bible as { characters?: Array<{ id: string; name: string }> } | undefined)?.characters) ?? [];
  const parts = ['visual', ...characters.map((ch) => `character:${ch.id}`)];

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">{c.bibleTitle}</h2>
        <p className="max-w-3xl text-sm text-gray-500">{c.bibleHint}</p>
      </div>
      {!state && !message && <p className="text-sm text-gray-500">…</p>}
      {state && (
        <>
          <p className="text-sm text-gray-600">{c.version}: <strong>{state.version}</strong> · <span className="font-mono text-xs">{state.contentHash.slice(0, 12)}</span></p>
          <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} aria-label={c.bibleTitle}
            className="h-96 w-full rounded-lg border border-gray-300 p-3 font-mono text-xs" />
          <button type="button" onClick={onSave} disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{c.save}</button>
          <div>
            <h3 className="text-sm font-semibold text-gray-800">{c.locks}</h3>
            <ul className="mt-2 space-y-1 text-sm">
              {parts.map((part) => {
                const locked = state.lockedParts.includes(part);
                const stale = state.staleParts.includes(part);
                return (
                  <li key={part} className="flex flex-wrap items-center gap-2">
                    <code className="rounded bg-gray-100 px-1.5 py-0.5 text-xs">{part}</code>
                    {locked && <span className="text-xs font-semibold text-emerald-700">{c.locked}</span>}
                    {stale && <span className="text-xs font-semibold text-amber-700">{c.stale}</span>}
                    <button type="button" onClick={() => onLock(part, !locked)} className="text-xs font-semibold text-indigo-600 hover:underline">{locked ? c.unlock : c.lock}</button>
                  </li>
                );
              })}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-semibold text-gray-800">{c.history}</h3>
            <ul className="mt-2 space-y-1 text-xs text-gray-600">
              {versions.map((v) => <li key={v.version}>v{v.version} · {new Date(v.createdAt).toLocaleString()} {v.note ? `· ${v.note}` : ''}</li>)}
            </ul>
          </div>
        </>
      )}
      {message && <p role="status" className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>}
    </section>
  );
}
