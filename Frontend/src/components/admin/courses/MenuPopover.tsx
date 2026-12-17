/**
 * Small accessible popover used by the curriculum editor's lesson rows ("Video & voice" and the ⋯ menu).
 * It is a non-modal dialog, not role="menu", because its content mixes buttons with selects and checkboxes.
 * Keyboard: Enter/Space opens and focuses the first control, ArrowUp/ArrowDown/Home/End move between controls,
 * Escape closes and returns focus to the trigger; a click outside or Tab-ing out of it closes it too.
 */
import { ReactNode, useCallback, useEffect, useId, useRef, useState, KeyboardEvent } from 'react';

const FOCUSABLE = 'button:not([disabled]), select:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function MenuPopover({ label, trigger, triggerClassName, panelClassName = '', children, testId }: {
  /** Accessible name of the panel (and the trigger's tooltip). */
  label: string;
  trigger: ReactNode;
  triggerClassName: string;
  panelClassName?: string;
  /** Rendered only while open; `close` lets an item close the popover after it acts. */
  children: (close: () => void) => ReactNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const close = useCallback((returnFocus = false) => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    // Once the panel is painted: keep it on screen (it is right-aligned to its trigger, which on a phone may sit far
    // from the right edge, so it can stick out on the left) and focus its first control for keyboard users.
    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const left = panel.getBoundingClientRect().left;
      if (left < 8) panel.style.transform = `translateX(${8 - left}px)`;
      panel.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    });
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const onPanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    // Selects and text fields use the arrow keys themselves.
    const target = e.target as HTMLElement;
    if (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' || (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'checkbox')) return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    if (!items.length) return;
    e.preventDefault();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : e.key === 'ArrowDown' ? (current + 1) % items.length : (current - 1 + items.length) % items.length;
    items[next].focus();
  };

  return (
    <div
      ref={rootRef}
      className="relative shrink-0"
      data-testid={testId}
      // Close when keyboard focus moves to something outside. A null relatedTarget (the window lost focus, e.g. the
      // file picker opened) must not close it, or the hidden file input would unmount before its change event.
      onBlur={(e) => {
        if (open && e.relatedTarget && !rootRef.current?.contains(e.relatedTarget as Node)) close();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={label}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); }
        }}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label={label}
          onKeyDown={onPanelKeyDown}
          className={`absolute right-0 top-full z-40 mt-1 max-h-[min(32rem,75vh)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white p-2 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900 ${panelClassName}`}
        >
          {children(() => close(true))}
        </div>
      )}
    </div>
  );
}

/** One full-width action inside a MenuPopover. */
export function MenuItem({ onClick, disabled, danger, hint, children, testId }: {
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  hint?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={`flex w-full flex-col items-start rounded-lg px-2.5 py-1.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 ${
        danger
          ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40'
          : 'text-slate-800 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800'
      }`}
    >
      <span className="font-medium">{children}</span>
      {hint && <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">{hint}</span>}
    </button>
  );
}

/** Small uppercase heading that separates groups inside a MenuPopover. */
export function MenuHeading({ children }: { children: ReactNode }) {
  return <p className="px-2.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400 first:pt-0.5 dark:text-slate-500">{children}</p>;
}
