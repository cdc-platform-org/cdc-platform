/**
 * The floating pieces of menu editing: right-click menu, delete confirmation and the Trash window.
 * All are portalled to <body>, because the sidebar is a transformed drawer that would otherwise trap them.
 */
import { ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, Trash2, X } from 'lucide-react';
import type { adminDict } from '../../../data/adminDict';

export type MenuText = Record<keyof typeof adminDict.en.menuEditor, string>;

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
}

export function ContextMenu({ x, y, label, disabled, onDelete, onClose }: {
  x: number; y: number; label: string; disabled: boolean; onDelete: () => void; onClose: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  useEffect(() => {
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('resize', onClose);
    document.addEventListener('scroll', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('scroll', outside, true);
    };
  }, [onClose]);

  return createPortal(
    <div
      ref={box}
      role="menu"
      style={{ left: Math.min(x, window.innerWidth - 220), top: Math.min(y, window.innerHeight - 56) }}
      className="fixed z-[70] min-w-[12rem] rounded-xl border border-slate-700 bg-slate-900 p-1 shadow-2xl"
    >
      <button
        type="button"
        role="menuitem"
        autoFocus
        disabled={disabled}
        onClick={onDelete}
        className="flex w-full items-center gap-2 rounded-lg border-none bg-transparent px-3 py-2 text-left text-sm text-red-400 enabled:cursor-pointer enabled:hover:bg-slate-800 disabled:text-slate-500"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
        {label}
      </button>
    </div>,
    document.body,
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEscape(onClose);
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[80vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 text-gray-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100"
      >
        <h2 className="m-0 mb-3 text-base font-bold">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

const plainButton = 'cursor-pointer rounded-lg border border-gray-300 bg-transparent px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';

export function ConfirmRemoveDialog({ text, name, detail, onConfirm, onClose }: {
  text: MenuText; name: string; detail: string; onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Dialog title={text.confirmTitle} onClose={onClose}>
      <p className="m-0 text-sm font-semibold">{name}</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-slate-400">{detail}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" autoFocus onClick={onClose} className={plainButton}>{text.cancel}</button>
        <button type="button" onClick={onConfirm} className="cursor-pointer rounded-lg border-none bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700">
          {text.delete}
        </button>
      </div>
    </Dialog>
  );
}

export interface TrashEntry { key: string; name: string; detail: string }

export function TrashDialog({ text, entries, onRestore, onClose }: {
  text: MenuText; entries: TrashEntry[]; onRestore: (key: string) => void; onClose: () => void;
}) {
  return (
    <Dialog title={text.trash} onClose={onClose}>
      <p className="m-0 mb-3 text-sm text-gray-600 dark:text-slate-400">{entries.length ? text.trashHint : text.trashEmpty}</p>
      <ul className="m-0 list-none space-y-2 p-0">
        {entries.map((entry) => (
          <li key={entry.key} className="flex items-center gap-3 rounded-xl border border-gray-200 px-3 py-2 dark:border-slate-700">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{entry.name}</div>
              <div className="break-words text-xs text-gray-500 dark:text-slate-500">{entry.detail}</div>
            </div>
            <button type="button" onClick={() => onRestore(entry.key)} className={`${plainButton} flex shrink-0 items-center gap-1.5`}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {text.restore}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end">
        <button type="button" onClick={onClose} className={`${plainButton} flex items-center gap-1.5`}>
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          {text.close}
        </button>
      </div>
    </Dialog>
  );
}
