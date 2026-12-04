// CNC studio: the font list of the "Text & signs" tab, every entry drawn in its own font (a live sample of the
// user's text). The .ttf files are served from public/fonts/cnc (the same files the server typesets with, see
// cncDesignService CNC_FONTS); the browser loads a font only when its sample is shown.
// Copy: public/locales/<lang>/cncDxf.json (font*).
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Check, ChevronDown } from 'lucide-react';
import { CNC_FONTS, toAsomtavruli, type CncFontId } from '../../../services/cncDesignService';

export const fontFamily = (id: CncFontId) => `cnc-font-${id}`;

/** @font-face rules for the samples (a font with a fallback lists both files, like the server does). */
export function CncFontFaces() {
  const css = CNC_FONTS.map((f) => {
    const fb = 'fallback' in f ? `@font-face{font-family:"${fontFamily(f.id)}-fb";src:url(/fonts/cnc/${f.fallback}) format("truetype");font-display:swap}` : '';
    return `@font-face{font-family:"${fontFamily(f.id)}";src:url(/fonts/cnc/${f.file}) format("truetype");font-display:swap}${fb}`;
  }).join('');
  return <style>{css}</style>;
}

export const fontStack = (id: CncFontId) => {
  const f = CNC_FONTS.find((x) => x.id === id);
  return `"${fontFamily(id)}"${f && 'fallback' in f ? `, "${fontFamily(id)}-fb"` : ''}, sans-serif`;
};

export default function CncFontPicker({ value, sample, onChange }: { value: CncFontId; sample: string; onChange: (id: CncFontId) => void }) {
  const { t } = useTranslation('cncDxf');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e: MouseEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  // The first line of the user's text (short), or a bilingual sample.
  const line = (sample.split('\n').find((l) => l.trim()) ?? '').trim().slice(0, 24) || 'ნინო Nino';
  const shown = (id: CncFontId) => (id === 'asomtavruli' ? toAsomtavruli(line) : line);

  return (
    <div ref={rootRef} className="relative">
      <p className="mb-1 text-xs font-bold text-slate-700 dark:text-slate-200">{t('fontLabel')}</p>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open} data-testid="cnc-font-button"
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-left">
        <span className="min-w-0">
          <span className="block truncate text-xl leading-tight text-slate-900 dark:text-white" style={{ fontFamily: fontStack(value) }}>{shown(value)}</span>
          <span className="block text-[11px] text-slate-500">{t(`font_${value}`)}</span>
        </span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <ul role="listbox" aria-label={t('fontLabel')} className="absolute z-30 mt-1 max-h-80 w-full overflow-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1 shadow-xl" data-testid="cnc-font-list">
          {CNC_FONTS.map((f) => (
            <li key={f.id} role="option" aria-selected={value === f.id}>
              <button type="button" onClick={() => { onChange(f.id); setOpen(false); }} data-testid={`cnc-font-${f.id}`}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left hover:bg-cyan-50 dark:hover:bg-cyan-950/30 ${value === f.id ? 'bg-cyan-50 dark:bg-cyan-950/30' : ''}`}>
                <span className="min-w-0">
                  <span className="block truncate text-lg leading-tight text-slate-900 dark:text-white" style={{ fontFamily: fontStack(f.id) }}>{shown(f.id)}</span>
                  <span className="block text-[11px] text-slate-500">{t(`font_${f.id}`)}</span>
                </span>
                {value === f.id && <Check className="h-4 w-4 shrink-0 text-cyan-600" aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
