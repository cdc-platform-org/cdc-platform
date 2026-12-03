// A small confirmation dialog in the stage's dark glass style, used before anything replaces the student's
// saved plan (a new demo, a new diagnostic, another teaching language). It is an alertdialog: the safe
// answer ("keep my plan") has the focus when it opens, Escape and a click outside cancel, Tab stays inside,
// and the focus returns to what had it before. Nothing happens until the student confirms.
import { useEffect, useRef } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';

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
      <div className="absolute inset-0 bg-aia-night/75 backdrop-blur-md" aria-hidden="true" onClick={() => !busy && onCancel()} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="aia-confirm-title" aria-describedby="aia-confirm-body" className="aia-in relative w-full max-w-md overflow-hidden rounded-[28px] border border-white/[0.12] bg-aia-panel p-6 shadow-[0_40px_100px_-20px_rgba(139,92,246,0.5)]">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-48 w-48 rounded-full bg-aia-violet/25 blur-3xl" />
        <div className="relative flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-aia-violet/35 to-aia-magenta/25 text-aia-violet-soft ring-1 ring-white/10">
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 id="aia-confirm-title" className="text-base font-semibold tracking-tight text-white">
              {title}
            </h2>
            <p id="aia-confirm-body" className="mt-1.5 text-[13px] leading-relaxed text-aia-mute">
              {body}
            </p>
          </div>
        </div>
        <div className="relative mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button ref={cancelRef} type="button" onClick={onCancel} disabled={busy} data-testid="confirm-cancel" className="rounded-full border border-white/[0.14] bg-white/[0.06] px-5 py-2.5 text-xs font-semibold text-aia-ink transition hover:bg-white/[0.12] focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70 disabled:opacity-50">
            {cancelLabel}
          </button>
          <button ref={confirmRef} type="button" onClick={onConfirm} disabled={busy} data-testid="confirm-yes" className="inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#C026D3] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_8px_24px_-8px_rgba(192,38,211,0.7)] transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-magenta/70 disabled:opacity-60">
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
