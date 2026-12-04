// "Your files" for Photo to CNC DXF: the last DXF/SVG sets this browser made, kept in localStorage (the server
// never stores photos or files, Backend routes/cncDxf.ts). Shown in the studio and, after a trial or access has
// ended, by <ToolAccessGate expired> so earlier files can still be downloaded while new generations are blocked.
// Exports: rememberCncFiles (called by CncDxfStudio after a successful generate), CncHistory (the list).
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Download, FolderClock, Trash2 } from 'lucide-react';
import { downloadText, type CncFiles } from '../../../services/cncDxfService';

const KEY = 'cdc-cnc-dxf-history';
const EVENT = 'cdc:cnc-history';
const MAX_ITEMS = 8;
// localStorage holds ~5 MB per site; the history keeps well under that so other features still have room.
const MAX_CHARS = 3_000_000;

export interface CncHistoryItem {
  id: string;
  createdAt: string;
  widthMm: number;
  heightMm: number;
  filenames: CncFiles['filenames'];
  dxf: string;
  dxfR12: string;
  svg: string;
}

function read(): CncHistoryItem[] {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(KEY) : null;
    const list = raw ? (JSON.parse(raw) as CncHistoryItem[]) : [];
    return Array.isArray(list) ? list.filter((i) => i && typeof i.dxf === 'string' && i.filenames) : [];
  } catch {
    return [];
  }
}

function write(list: CncHistoryItem[]) {
  let kept = list.slice(0, MAX_ITEMS);
  // Drop the oldest until it fits (one very detailed drawing can be large).
  while (kept.length > 0 && JSON.stringify(kept).length > MAX_CHARS) kept = kept.slice(0, -1);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage full or private mode: the history is a convenience, the download already happened.
  }
  window.dispatchEvent(new Event(EVENT));
}

export function rememberCncFiles(files: CncFiles) {
  const item: CncHistoryItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
    widthMm: files.widthMm,
    heightMm: files.heightMm,
    filenames: files.filenames,
    dxf: files.dxf,
    dxfR12: files.dxfR12,
    svg: files.svg,
  };
  write([item, ...read()]);
}

export default function CncHistory({ className = '' }: { className?: string }) {
  const { t, i18n } = useTranslation('cncDxf');
  const [items, setItems] = useState<CncHistoryItem[]>([]);
  useEffect(() => {
    const sync = () => setItems(read());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  if (items.length === 0) return null;
  const date = (iso: string) => new Date(iso).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  const link = 'inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-cyan-700 hover:bg-cyan-50 dark:text-cyan-300 dark:hover:bg-cyan-950/40';

  return (
    <section className={`rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 ${className}`} data-testid="cnc-history">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><FolderClock className="h-4 w-4 text-cyan-600" aria-hidden />{t('historyTitle')}</h2>
        <button type="button" onClick={() => write([])} className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" aria-hidden />{t('historyClear')}</button>
      </div>
      <p className="mb-3 text-xs text-slate-500">{t('historyHint')}</p>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">{item.filenames.dxf}</p>
              <p className="text-xs text-slate-500">{date(item.createdAt)} · {item.widthMm.toFixed(0)} × {item.heightMm.toFixed(0)} {t('mm')}</p>
            </div>
            <div className="flex flex-wrap gap-1">
              <button type="button" className={link} onClick={() => downloadText(item.dxf, item.filenames.dxf, 'application/dxf')}><Download className="h-3.5 w-3.5" aria-hidden />DXF R2000</button>
              <button type="button" className={link} onClick={() => downloadText(item.dxfR12, item.filenames.dxfR12, 'application/dxf')}><Download className="h-3.5 w-3.5" aria-hidden />R12</button>
              <button type="button" className={link} onClick={() => downloadText(item.svg, item.filenames.svg, 'image/svg+xml')}><Download className="h-3.5 w-3.5" aria-hidden />SVG</button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
