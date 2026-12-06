/**
 * Component (admin users table).
 * One compact "Actions ▾" dropdown per row, replacing the wall of inline
 * buttons. What the items DO (handlers, permission checks) lives in
 * pages/admin/users.tsx — this file only renders and positions the menu.
 *
 * Why a portal + fixed position: the table sits inside `overflow-x-auto`,
 * which also clips vertically, so an absolutely-positioned menu would be cut
 * off on the last rows. The menu is rendered into <body> and placed from the
 * trigger's bounding box (flipping upward when there is no room below).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';

export interface RowActionItem {
  key: string;
  label: string;
  /** Either a click handler or a link target. */
  onSelect?: () => void;
  href?: string;
  tone?: 'default' | 'danger' | 'success';
  testId?: string;
}

const TONE: Record<NonNullable<RowActionItem['tone']>, string> = {
  default: 'text-gray-700 dark:text-slate-200 hover:bg-gray-100 dark:hover:bg-slate-800',
  danger: 'text-rose-700 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10',
  success: 'text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10',
};

const MENU_WIDTH = 248;
const GAP = 4;

export default function RowActionsMenu({
  label,
  items,
  disabled,
}: {
  label: string;
  items: RowActionItem[];
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  // Place the menu from the trigger; right-align it to the trigger and flip
  // above it when the space below is smaller than the menu itself.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    const menuH = menuRef.current?.offsetHeight ?? items.length * 36 + 8;
    const fitsBelow = r.bottom + GAP + menuH <= window.innerHeight - 8;
    setPos(fitsBelow ? { top: r.bottom + GAP, left } : { bottom: window.innerHeight - r.top + GAP, left });
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    // A fixed-position menu would drift away from its row on scroll/resize.
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [open, close]);

  if (items.length === 0) return null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1 text-xs font-medium text-gray-700 dark:text-slate-200 bg-gray-100 dark:bg-slate-800 hover:bg-gray-200 dark:hover:bg-slate-700 px-3 py-1.5 rounded-lg disabled:opacity-50"
        data-testid="row-actions-trigger"
      >
        {label}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: 'fixed', width: MENU_WIDTH, top: pos?.top, bottom: pos?.bottom, left: pos?.left ?? -9999 }}
            className="z-[100] rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl py-1"
          >
            {items.map((item) => {
              const cls = `block w-full text-left text-xs font-medium px-3.5 py-2 ${TONE[item.tone ?? 'default']}`;
              return item.href ? (
                <Link key={item.key} href={item.href} role="menuitem" className={cls} data-testid={item.testId} onClick={close}>
                  {item.label}
                </Link>
              ) : (
                <button
                  key={item.key}
                  type="button"
                  role="menuitem"
                  className={cls}
                  data-testid={item.testId}
                  onClick={() => {
                    close();
                    item.onSelect?.();
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
