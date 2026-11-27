// The only trace of cost on the stage page: a small quiet shield icon in the top bar. Today's usage
// (answers, voice characters, recognised seconds, estimated spend) opens in a popover on request,
// so a presentation screen stays free of admin bars and counters.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ShieldCheck } from 'lucide-react';
import type { UsageSnapshot } from '../../services/liveAvatarService';

interface Props {
  usage: UsageSnapshot | null;
  /** The prepared design scenario was used because the model was unavailable. */
  fallbackUsed: boolean;
  onOpen: () => void;
}

export default function UsageInfo({ usage, fallbackUsed, onOpen }: Props) {
  const { t } = useTranslation('aiaDemo');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => !rootRef.current?.contains(event.target as Node) && setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const rows: Array<[string, string]> = usage
    ? [
        [t('usage.rounds'), `${usage.usage.practiceRounds} / ${usage.limits.practiceRounds}`],
        [t('usage.voice'), `${usage.usage.ttsChars} / ${usage.limits.ttsChars}`],
        [t('usage.recognition'), String(usage.usage.sttSeconds)],
        [t('usage.cost'), `$${usage.costUsd.total.toFixed(3)} / $${usage.limits.maxCostUsd.toFixed(2)}`],
      ]
    : [];

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => {
          if (!open) onOpen();
          setOpen((v) => !v);
        }}
        aria-label={t('usage.button')}
        aria-expanded={open}
        data-testid="usage-info-button"
        className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.06] bg-white/[0.02] text-slate-500 transition hover:bg-white/[0.07] hover:text-teal-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
      >
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div role="dialog" aria-label={t('usage.title')} data-testid="usage-popover" className="absolute right-0 top-full z-50 mt-2 w-72 max-w-[85vw] rounded-2xl border border-white/[0.1] bg-[#0E131D]/95 px-4 py-3 text-sm shadow-2xl backdrop-blur-xl">
          <p className="flex items-center gap-2 text-[11px] font-medium text-teal-300">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-400" />
            {t('usage.title')}
          </p>
          <dl className="mt-2 space-y-1.5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 text-xs">
                <dt className="text-slate-400">{label}</dt>
                <dd className="font-mono text-slate-100">{value}</dd>
              </div>
            ))}
            {rows.length === 0 && <p className="text-slate-400">—</p>}
          </dl>
          {fallbackUsed && <p data-testid="fallback-note" className="mt-3 border-t border-white/10 pt-3 text-xs text-amber-300">{t('usage.fallback')}</p>}
        </div>
      )}
    </div>
  );
}
