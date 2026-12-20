// The AI effort picker of the Aia chat - Auto / სწრაფი / ღრმა ანალიზი as a small segmented control above the
// input - and the one-time "answered by the fast model" pill. A used-up deep option is dimmed and disabled,
// with "ლიმიტი აღდგება 20 დეკ, 16:34" (the user's local time, utils/formatResetAt.ts) under it; a user who had
// picked deep keeps that pick, and the server answers with the fast model until deep is back.
// State and the server round-trips: useEffortTier.ts.
import { useTranslation } from 'next-i18next';
import { Brain, Wand2, X, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { EffortTier, EffortTierStatus } from '../../services/aiaDemoService';
import { formatResetAt } from '../../utils/formatResetAt';

const OPTIONS: Array<{ tier: EffortTier; icon: LucideIcon }> = [
  { tier: 'auto', icon: Wand2 },
  { tier: 'fast', icon: Zap },
  { tier: 'deep', icon: Brain },
];

interface PickerProps {
  tier: EffortTier;
  statuses: EffortTierStatus[];
  onSelect: (tier: EffortTier) => void;
}

export default function EffortTierPicker({ tier, statuses, onSelect }: PickerProps) {
  const { t, i18n } = useTranslation('aiaDemo');
  const deep = statuses.find((s) => s.tier === 'deep');
  const deepOff = !!deep && !deep.available;
  const resetAt = deepOff ? deep?.resetAt ?? null : null;
  const resetText = resetAt ? t('effort.resetsAt', { time: formatResetAt(resetAt, i18n.language) }) : null;
  const deepHint = deep && deep.remaining !== null && deep.limit !== null ? t('effort.remaining', { remaining: deep.remaining, limit: deep.limit }) : undefined;

  return (
    <div className="mb-3 w-full">
      <div role="group" aria-label={t('effort.label')} data-testid="effort-picker" className="flex w-full gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] p-1">
        {OPTIONS.map(({ tier: value, icon: Icon }) => {
          const off = value === 'deep' && deepOff;
          const picked = tier === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={picked}
              disabled={off}
              aria-describedby={off && resetText ? 'aia-effort-reset' : undefined}
              title={value === 'deep' ? deepHint : undefined}
              onClick={() => onSelect(value)}
              data-testid={`effort-${value}`}
              data-available={off ? 'false' : 'true'}
              className={`flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-[12px] font-semibold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70 disabled:cursor-not-allowed ${
                picked ? 'bg-white/[0.14] text-white shadow-[0_4px_14px_-6px_rgba(34,211,238,0.6)]' : 'text-aia-mute hover:bg-white/[0.07] hover:text-aia-ink'
              } ${off ? 'opacity-40 hover:bg-transparent' : ''}`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t(`effort.${value}`)}</span>
            </button>
          );
        })}
      </div>
      {resetText && (
        <p id="aia-effort-reset" data-testid="effort-reset" className="mt-1.5 pr-2 text-right text-[11px] text-aia-faint">
          {resetText}
        </p>
      )}
    </div>
  );
}

interface PillProps {
  resetAt: string | null;
  onDismiss: () => void;
}

/** "Deep limit reached - answered by the fast model", shown once (useEffortTier.ts decides when). */
export function EffortFallbackPill({ resetAt, onDismiss }: PillProps) {
  const { t, i18n } = useTranslation('aiaDemo');
  const when = resetAt ? ` ${t('effort.resetsAt', { time: formatResetAt(resetAt, i18n.language) })}` : '';
  return (
    <div role="status" data-testid="effort-fallback" className="mb-3 inline-flex max-w-full items-center gap-2 rounded-full border border-aia-cyan/25 bg-aia-cyan/[0.08] py-1 pl-3 pr-1 text-left text-[11.5px] leading-snug text-aia-cyan-soft">
      <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0">
        {t('effort.fallback')}
        {when}
      </span>
      <button type="button" onClick={onDismiss} aria-label={t('effort.dismiss')} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-aia-faint transition hover:bg-white/10 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70">
        <X className="h-3 w-3" aria-hidden="true" />
      </button>
    </div>
  );
}
