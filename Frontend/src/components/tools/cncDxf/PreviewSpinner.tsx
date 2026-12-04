// CNC studio: the centred "building contours" spinner over a preview while the server traces (all three tabs).
import { Loader2 } from 'lucide-react';

export default function PreviewSpinner({ label }: { label: string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-2xl bg-white/50 dark:bg-slate-950/50" role="status" aria-live="polite" data-testid="cnc-preview-spinner">
      <span className="inline-flex items-center gap-2 rounded-full bg-white/95 dark:bg-slate-900/95 px-4 py-2 text-sm font-semibold text-slate-700 dark:text-slate-200 shadow-lg">
        <Loader2 className="h-5 w-5 animate-spin text-cyan-600" aria-hidden />{label}
      </span>
    </div>
  );
}
