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
        className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.07] bg-white/[0.03] text-aia-faint transition hover:bg-white/[0.1] hover:text-aia-cyan-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70"
      >
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="dialog" aria-label={t('usage.title')} data-testid="usage-popover" className="aia-in absolute right-0 top-full z-50 mt-2 w-72 max-w-[85vw] rounded-2xl border border-white/[0.1] bg-aia-panel/95 px-4 py-3.5 text-sm shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] backdrop-blur-2xl">
          <p className="flex items-center gap-2 text-[11px] font-semibold text-aia-cyan-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-aia-cyan shadow-[0_0_8px_rgba(34,211,238,0.9)]" />
            {t('usage.title')}
          </p>
          <dl className="mt-2.5 space-y-2">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 text-xs">
                <dt className="text-aia-mute">{label}</dt>
                <dd className="font-mono text-aia-ink">{value}</dd>
              </div>
            ))}
            {rows.length === 0 && <p className="text-aia-mute">—</p>}
          </dl>
          {fallbackUsed && <p data-testid="fallback-note" className="mt-3 border-t border-white/10 pt-3 text-xs text-amber-300">{t('usage.fallback')}</p>}
        </div>
      )}
    </div>
  );
}
