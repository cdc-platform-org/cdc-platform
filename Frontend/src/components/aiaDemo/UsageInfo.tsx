// The only trace of cost on the stage page: a small info icon. Today's usage (how many
// answers, voice characters, recognised seconds, estimated spend) opens in a popover
// on request, so a presentation screen stays free of admin bars and counters.
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Info } from 'lucide-react';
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
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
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
        className="rounded-full p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      >
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="dialog" aria-label={t('usage.title')} data-testid="usage-popover" className="absolute right-0 top-full z-20 mt-2 w-72 max-w-[85vw] rounded-xl border border-white/15 bg-slate-900 p-4 text-sm shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-wide text-cyan-300">{t('usage.title')}</p>
          <dl className="mt-2 space-y-1.5">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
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
