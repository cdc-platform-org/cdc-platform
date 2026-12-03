// ============================================================
// Today's usage and limits of the signed-in user: video minutes, voice
// characters, practice rounds and the combined cost, with the cost split into
// its three components (AI text / speech / video). Numbers come from the
// server ledger (UsageSnapshot); the limits themselves are enforced by the API.
// ============================================================
import { useTranslation } from 'next-i18next';
import { UsageSnapshot } from '../../services/liveAvatarService';

function Meter({ label, value, used, limit }: { label: string; value: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <div className="min-w-[8rem] flex-1">
      <div className="flex justify-between gap-2 text-xs">
        <span className="font-semibold text-cdc-ink">{label}</span>
        <span className="text-cdc-muted">{value}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)}>
        <div className={`h-full ${pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-purple-500'}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const usd = (n: number) => `$${n.toFixed(n < 0.1 ? 4 : 2)}`;

export default function UsageBar({ usage }: { usage: UsageSnapshot | null }) {
  const { t } = useTranslation('languageTeacher');
  if (!usage) return null;
  const { usage: u, limits: l, costUsd: c } = usage;
  return (
    <section className="rounded-xl border border-cdc-border bg-cdc-surface p-3" aria-label={t('usage.title')}>
      <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-cdc-muted">{t('usage.title')}</h3>
      <div className="flex flex-wrap gap-4">
        <Meter label={t('usage.video')} value={t('usage.minutes', { used: Math.ceil(u.videoSeconds / 60), limit: Math.round(l.videoSeconds / 60) })} used={u.videoSeconds} limit={l.videoSeconds} />
        <Meter label={t('usage.voice')} value={t('usage.chars', { used: u.ttsChars, limit: l.ttsChars })} used={u.ttsChars} limit={l.ttsChars} />
        <Meter label={t('usage.rounds')} value={`${u.practiceRounds} / ${l.practiceRounds}`} used={u.practiceRounds} limit={l.practiceRounds} />
        <Meter label={t('usage.cost')} value={`${usd(c.total)} / ${usd(l.maxCostUsd)}`} used={c.total} limit={l.maxCostUsd} />
      </div>
      <p className="mt-2 text-xs text-cdc-muted">{t('usage.breakdown', { llm: usd(c.llm), speech: usd(c.speech), video: usd(c.video) })}</p>
    </section>
  );
}
