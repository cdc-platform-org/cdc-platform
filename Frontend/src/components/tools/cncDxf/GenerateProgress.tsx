// Progress indicator while Photo to CNC DXF builds files (CncDxfStudio): the server answers in one response, so
// the steps advance on a timer that matches typical run times and stop on the last step until the answer arrives.
// AI mode adds the "AI drawing" step first (it is the slow part, ~10-30 s).
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Check, Loader2 } from 'lucide-react';

export default function GenerateProgress({ ai }: { ai: boolean }) {
  const { t } = useTranslation('cncDxf');
  const steps = [...(ai ? [t('progressAi')] : []), t('progressTrace'), t('progressCam'), t('progressExport')];
  const stepMs = ai ? 6000 : 900;
  const [current, setCurrent] = useState(0);
  useEffect(() => {
    setCurrent(0);
    const id = window.setInterval(() => setCurrent((c) => Math.min(c + 1, steps.length - 1)), stepMs);
    return () => window.clearInterval(id);
    // steps.length is fixed for one run (ai does not change while busy).
  }, [ai, stepMs, steps.length]);
  const percent = Math.round(((current + 0.5) / steps.length) * 100);

  return (
    <div className="rounded-3xl border border-cyan-200 dark:border-cyan-900 bg-cyan-50/60 dark:bg-cyan-950/20 p-5" role="status" aria-live="polite" data-testid="cnc-progress">
      <div className="h-2 w-full overflow-hidden rounded-full bg-white dark:bg-slate-800">
        <div className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-emerald-500 transition-all duration-700" style={{ width: `${percent}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2">
        {steps.map((label, i) => (
          <li key={label} className={`flex items-center gap-2 text-sm ${i <= current ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-400'}`}>
            {i < current ? <Check className="h-4 w-4 text-emerald-600" aria-hidden /> : i === current ? <Loader2 className="h-4 w-4 animate-spin text-cyan-600" aria-hidden /> : <span className="h-4 w-4 rounded-full border-2 border-slate-300 dark:border-slate-600" aria-hidden />}
            {label}
          </li>
        ))}
      </ol>
    </div>
  );
}
