// A small confirmation dialog in the stage's dark glass style, used before anything replaces the student's
// saved plan (a new demo, a new diagnostic, another teaching language). It is an alertdialog: the safe
// answer ("keep my plan") has the focus when it opens, Escape and a click outside cancel, Tab stays inside,
// and the focus returns to what had it before. Nothing happens until the student confirms.
import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';

interface Props {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ConfirmDialog({ title, body, confirmLabel, cancelLabel, busy = false, onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    return () => before?.focus?.();
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (!busy) onCancel();
    } else if (event.key === 'Tab') {
      // Only two buttons: keep the focus cycling between them.
      const first = cancelRef.current;
      const last = confirmRef.current;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center px-4" onKeyDown={onKeyDown} data-testid="confirm-dialog">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" aria-hidden="true" onClick={() => !busy && onCancel()} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="aia-confirm-title" aria-describedby="aia-confirm-body" className="aia-in relative w-full max-w-md rounded-3xl border border-white/[0.12] bg-[#0E131D] p-6 shadow-2xl">
        <h2 id="aia-confirm-title" className="text-base font-semibold tracking-tight text-white">
          {title}
        </h2>
        <p id="aia-confirm-body" className="mt-2 text-[13px] leading-relaxed text-slate-300">
          {body}
        </p>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy} data-testid="confirm-cancel" className="rounded-full border border-white/[0.12] bg-white/[0.04] px-4 py-2 text-xs font-semibold text-slate-100 transition hover:bg-white/[0.08] focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 disabled:opacity-50">
            {cancelLabel}
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm} disabled={busy} data-testid="confirm-yes" className="inline-flex items-center justify-center gap-1.5 rounded-full bg-amber-400 px-4 py-2 text-xs font-semibold text-[#090C12] transition hover:bg-amber-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 disabled:opacity-60">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
