// Admin "Landing page showcase photos" of one ecosystem tool, shown under the tutorial video field in
// ToolTrialSettings (pages/admin/ecosystem-tools.tsx). Upload / replace / delete / re-order photos with a title and a
// short description; the tool's landing (dxf.cdc.org.ge, standalone/DxfLanding.tsx) shows them, or its built-in
// pictures when the list is empty. API: services/toolAccessService.ts -> Backend routes/admin/adminToolShowcase.ts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Images, Loader2, RefreshCw, Save, Trash2 } from 'lucide-react';
import {
  adminAddToolShowcase, adminDeleteToolShowcase, adminListToolShowcase, adminReorderToolShowcase, adminReplaceToolShowcaseImage, adminUpdateToolShowcase,
  type ToolShowcaseItem,
} from '../../../services/toolAccessService';
import { TOOL_ACCESS_DICT } from './toolAccessDict';

const MAX_ITEMS = 12; // Backend SHOWCASE_LIMITS.maxItems
const MAX_BYTES = 8 * 1024 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const field = 'w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-800 dark:text-slate-100';
const iconBtn = 'inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40';

type Text = { title: string; description: string };

export default function ToolShowcaseManager({ toolKey, lang }: { toolKey: string; lang: 'ka' | 'en' }) {
  const d = TOOL_ACCESS_DICT[lang].showcase;
  const errorText = TOOL_ACCESS_DICT[lang].error;
  const [items, setItems] = useState<ToolShowcaseItem[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Text>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [newText, setNewText] = useState<Text>({ title: '', description: '' });
  const [newFile, setNewFile] = useState<File | null>(null);
  const addInput = useRef<HTMLInputElement>(null);

  const apply = (list: ToolShowcaseItem[]) => {
    setItems(list);
    setDrafts(Object.fromEntries(list.map((i) => [i.id, { title: i.title, description: i.description }])));
  };

  const load = useCallback(async () => {
    try { apply(await adminListToolShowcase(toolKey)); } catch { setMessage({ ok: false, text: errorText }); }
  }, [toolKey, errorText]);
  useEffect(() => { void load(); }, [load]);

  const okFile = (file: File | undefined | null): file is File => !!file && TYPES.includes(file.type) && file.size <= MAX_BYTES;

  const run = async (key: string, action: () => Promise<ToolShowcaseItem[]>) => {
    setBusy(key); setMessage(null);
    try {
      apply(await action());
      setMessage({ ok: true, text: TOOL_ACCESS_DICT[lang].saved });
      return true;
    } catch {
      setMessage({ ok: false, text: errorText });
      return false;
    } finally { setBusy(null); }
  };

  const add = async () => {
    if (!okFile(newFile)) { setMessage({ ok: false, text: d.badType }); return; }
    if ((items?.length ?? 0) >= MAX_ITEMS) { setMessage({ ok: false, text: d.full(MAX_ITEMS) }); return; }
    if (await run('add', () => adminAddToolShowcase(toolKey, newFile, newText))) {
      setNewFile(null); setNewText({ title: '', description: '' });
      if (addInput.current) addInput.current.value = '';
    }
  };

  const replace = (id: string, file: File | undefined) => {
    if (!okFile(file)) { setMessage({ ok: false, text: d.badType }); return; }
    void run(id, () => adminReplaceToolShowcaseImage(toolKey, id, file));
  };

  const move = (index: number, delta: number) => {
    if (!items) return;
    const ids = items.map((i) => i.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved);
    void run('order', () => adminReorderToolShowcase(toolKey, ids));
  };

  const remove = (id: string) => {
    if (!window.confirm(d.removeConfirm)) return;
    void run(id, () => adminDeleteToolShowcase(toolKey, id));
  };

  return (
    <div className="w-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4" data-testid={`tool-showcase-${toolKey}`}>
      <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Images className="h-4 w-4 text-indigo-600" aria-hidden />{d.title}</p>
      <p className="mt-1 text-xs text-slate-500">{d.hint}</p>

      {!items ? <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /></p> : (
        <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {items.length === 0 && <li className="text-xs text-slate-500">{d.empty}</li>}
          {items.map((item, index) => {
            const draft = drafts[item.id] ?? { title: item.title, description: item.description };
            const setDraft = (change: Partial<Text>) => setDrafts((all) => ({ ...all, [item.id]: { ...draft, ...change } }));
            return (
              <li key={item.id} className="flex flex-col gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/40 p-3">
                <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-white">
                  {/* eslint-disable-next-line @next/next/no-img-element -- CDN URL from the admin upload; next/image needs per-host config */}
                  <img src={item.imageUrl} alt={item.title} className="h-full w-full object-cover" />
                  <span className="absolute left-2 top-2 rounded-full bg-slate-900/70 px-2 py-0.5 text-xs font-bold text-white">{index + 1}</span>
                </div>
                <label className="flex flex-col gap-1 text-xs text-slate-500">{d.titleLabel}
                  <input className={field} maxLength={80} value={draft.title} placeholder={d.titlePlaceholder} onChange={(e) => setDraft({ title: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-slate-500">{d.descLabel}
                  <textarea className={field} rows={2} maxLength={240} value={draft.description} placeholder={d.descPlaceholder} onChange={(e) => setDraft({ description: e.target.value })} />
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className={iconBtn} disabled={busy !== null} onClick={() => void run(item.id, () => adminUpdateToolShowcase(toolKey, item.id, draft))}>
                    {busy === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Save className="h-3.5 w-3.5" aria-hidden />}{d.saveText}
                  </button>
                  <label className={`${iconBtn} cursor-pointer`}>
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden />{d.replace}
                    <input type="file" accept={TYPES.join(',')} className="hidden" disabled={busy !== null} onChange={(e) => { replace(item.id, e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  <button type="button" className={iconBtn} disabled={busy !== null || index === 0} onClick={() => move(index, -1)} aria-label={d.up} title={d.up}><ArrowUp className="h-3.5 w-3.5" aria-hidden /></button>
                  <button type="button" className={iconBtn} disabled={busy !== null || index === items.length - 1} onClick={() => move(index, 1)} aria-label={d.down} title={d.down}><ArrowDown className="h-3.5 w-3.5" aria-hidden /></button>
                  <button type="button" className={`${iconBtn} text-rose-600 dark:text-rose-400`} disabled={busy !== null} onClick={() => remove(item.id)}><Trash2 className="h-3.5 w-3.5" aria-hidden />{d.remove}</button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {(items?.length ?? 0) < MAX_ITEMS && (
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end">
          <label className="flex flex-col gap-1 text-xs text-slate-500">JPG / PNG / WebP
            <input ref={addInput} type="file" accept={TYPES.join(',')} className="text-xs" onChange={(e) => setNewFile(e.target.files?.[0] ?? null)} data-testid={`tool-showcase-file-${toolKey}`} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">{d.titleLabel}
            <input className={field} maxLength={80} value={newText.title} placeholder={d.titlePlaceholder} onChange={(e) => setNewText((v) => ({ ...v, title: e.target.value }))} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">{d.descLabel}
            <input className={field} maxLength={240} value={newText.description} placeholder={d.descPlaceholder} onChange={(e) => setNewText((v) => ({ ...v, description: e.target.value }))} />
          </label>
          <button type="button" disabled={busy !== null || !newFile} onClick={() => void add()} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy === 'add' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />}{d.add}
          </button>
        </div>
      )}
      {message && <p role="status" className={`mt-2 text-xs ${message.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{message.text}</p>}
    </div>
  );
}
