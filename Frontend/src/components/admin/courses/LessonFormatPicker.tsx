/**
 * Multi-select of the formats to generate for one lesson. Shows "AI Auto" while the syllabus match is in
 * use; the choice itself is held in courseGeneration.tsx so batch generation sees it.
 */
import { useEffect, useRef, useState } from 'react';
import type { LessonContentFormat } from '../../../services/courseService';
import { at } from '../../../i18n/admin';
import { FORMAT_OPTIONS } from './courseGeneration';

export function LessonFormatPicker({ formats, auto, onChange, onReset }: {
  formats: LessonContentFormat[];
  auto: boolean;
  onChange: (formats: LessonContentFormat[]) => void;
  onReset: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // The last checked format cannot be unchecked: there would be nothing to generate.
  const toggle = (key: LessonContentFormat) => {
    if (!formats.includes(key)) onChange([...formats, key]);
    else if (formats.length > 1) onChange(formats.filter((f) => f !== key));
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={at('Choose formats (auto-selected from syllabus)')}
        className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        <span>{formats.length} {at('formats')}</span>
        {auto && (
          <span className="rounded bg-indigo-50 px-1 text-[10px] text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">✨ AI Auto</span>
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 w-64 space-y-1.5 rounded-lg border border-slate-200 bg-white p-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1 dark:border-slate-800">
            <span className="font-semibold text-slate-700 dark:text-slate-200">{at('Lesson Formats')}</span>
            <button type="button" onClick={onReset} disabled={auto} className="text-[11px] text-indigo-600 hover:underline disabled:opacity-40 dark:text-indigo-400">
              {at('Reset to Auto')}
            </button>
          </div>
          {FORMAT_OPTIONS.map((opt) => (
            <label key={opt.key} className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
              <input type="checkbox" checked={formats.includes(opt.key)} onChange={() => toggle(opt.key)} className="mt-0.5 rounded border-slate-300" />
              <span className="leading-tight">
                <span className="block font-medium text-slate-800 dark:text-slate-100">{at(opt.label)}</span>
                <span className="block text-[10px] text-slate-500 dark:text-slate-400">{at(opt.hint)}</span>
              </span>
            </label>
          ))}
        </div>
      )}
    </div>
  );
}
