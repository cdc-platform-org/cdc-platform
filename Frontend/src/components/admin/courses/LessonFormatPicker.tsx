/**
 * Multi-select of the formats and assignment types to generate for one lesson. Shows "AI Auto" while the
 * syllabus match is in use; the choice itself is held in courseGeneration.tsx so batch generation sees it.
 * The rules of ticking a box live in lessonSelection.ts.
 */
import { useEffect, useRef, useState } from 'react';
import { at } from '../../../i18n/admin';
import type { AdminLesson } from '../../../types/lms';
import { ASSIGNMENT_OPTIONS, FORMAT_OPTIONS, toggleAssignmentType, toggleFormat, type LessonSelection } from './lessonSelection';

function Choice({ checked, disabled, label, hint, onChange }: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  hint: string;
  onChange: () => void;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} className="mt-0.5 rounded border-slate-300" />
      <span className="leading-tight">
        <span className="block font-medium text-slate-800 dark:text-slate-100">{at(label)}</span>
        <span className="block text-[10px] text-slate-500 dark:text-slate-400">{at(hint)}</span>
      </span>
    </label>
  );
}

export function LessonFormatPicker({ selection, lesson, auto, onChange, onReset }: {
  selection: LessonSelection;
  lesson: AdminLesson;
  auto: boolean;
  onChange: (selection: LessonSelection) => void;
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

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={at('Choose formats (auto-selected from syllabus)')}
        className="flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
      >
        <span>{selection.formats.length} {at('formats')}</span>
        {auto && (
          <span className="rounded bg-indigo-50 px-1 text-[10px] text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">✨ AI Auto</span>
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-1 max-h-96 w-72 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 pb-1 dark:border-slate-800">
            <span className="font-semibold text-slate-700 dark:text-slate-200">{at('Lesson Formats')}</span>
            <button type="button" onClick={onReset} disabled={auto} className="text-[11px] text-indigo-600 hover:underline disabled:opacity-40 dark:text-indigo-400">
              {at('Reset to Auto')}
            </button>
          </div>
          {FORMAT_OPTIONS.map((opt) => (
            <Choice
              key={opt.key}
              label={opt.label}
              hint={opt.hint}
              checked={selection.formats.includes(opt.key)}
              disabled={opt.key === 'quiz'}
              onChange={() => onChange(toggleFormat(selection, opt.key, lesson))}
            />
          ))}
          <p className="border-t border-slate-100 pt-1 font-semibold text-slate-700 dark:border-slate-800 dark:text-slate-200">{at('Assignment types')}</p>
          <Choice label="Quiz" hint="Always on: multiple-choice + short-answer" checked disabled onChange={() => {}} />
          {ASSIGNMENT_OPTIONS.map((opt) => (
            <Choice
              key={opt.key}
              label={opt.label}
              hint={opt.hint}
              checked={selection.assignmentTypes.includes(opt.key)}
              onChange={() => onChange(toggleAssignmentType(selection, opt.key))}
            />
          ))}
        </div>
      )}
    </div>
  );
}
