// Admin user page section "Ecosystem tool access" (pages/admin/users/[id].tsx): one card per tool in the Backend
// registry (config/ecosystemTools.ts) with the status badge, exact end time and days left, quick +7/+14/+30 days,
// unlimited, a custom number of days or an end date, revoke, and test credits for the wallet.
// API: src/services/toolAccessService.ts -> Backend routes/admin/adminToolAccess.ts (SUPER_ADMIN / MANAGER, audited).
import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Coins, Infinity as InfinityIcon, Loader2, Plus, ShieldOff, Wrench } from 'lucide-react';
import {
  extendUserToolAccess, getAdminUserToolAccess, grantUserTestCredits, revokeUserToolAccess,
  type AdminUserToolAccess, type ExtendToolAccessInput, type ToolAccessStatus,
} from '../../../services/toolAccessService';
import { TOOL_ACCESS_DICT } from './toolAccessDict';

const BADGE: Record<ToolAccessStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30',
  trial: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/10 dark:text-sky-300 dark:border-sky-500/30',
  expired: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30',
  revoked: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-300 dark:border-rose-500/30',
  none: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
};
const QUICK_DAYS = [7, 14, 30];
const chip = 'inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50';
const input = 'rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-800 dark:text-slate-100';

export default function UserToolAccessSection({ userId, lang }: { userId: string; lang: 'ka' | 'en' }) {
  const d = TOOL_ACCESS_DICT[lang];
  const [data, setData] = useState<AdminUserToolAccess | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [days, setDays] = useState<Record<string, string>>({});
  const [until, setUntil] = useState<Record<string, string>>({});
  const [credits, setCredits] = useState('50');

  const load = useCallback(async () => {
    try { setData(await getAdminUserToolAccess(userId)); } catch { setMessage({ ok: false, text: d.error }); }
  }, [userId, d.error]);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key); setMessage(null);
    try { await action(); await load(); setMessage({ ok: true, text: d.saved }); } catch { setMessage({ ok: false, text: d.error }); } finally { setBusy(null); }
  };
  const extend = (toolKey: string, value: ExtendToolAccessInput) => run(`${toolKey}:extend`, () => extendUserToolAccess(userId, toolKey, value));
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(lang === 'ka' ? 'ka-GE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : d.noExpiry);

  if (!data) return <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{message?.text ?? d.loading}</p>;

  return (
    <section className="space-y-4" data-testid="user-tool-access">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white"><Wrench className="h-5 w-5 text-indigo-600" aria-hidden />{d.sectionTitle}</h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-500 dark:text-slate-400">{d.sectionHint}</p>
      </div>

      {data.tools.map((tool) => {
        const ext = busy === `${tool.toolKey}:extend`;
        const customDays = Number.parseInt(days[tool.toolKey] ?? '', 10);
        return (
          <article key={tool.toolKey} className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-base font-bold text-slate-900 dark:text-white">{tool.name}</p>
                <p className="text-xs text-slate-500">{d.effective}: <span className="font-semibold">{tool.effectiveSource}</span>{tool.trialUsed ? ` · ${d.trialUsed}` : ''}</p>
              </div>
              <span className={`rounded-full border px-3 py-1 text-xs font-bold ${BADGE[tool.status]}`} data-testid={`tool-status-${tool.toolKey}`}>{d.status[tool.status]}</span>
            </div>

            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="flex items-center gap-2"><CalendarClock className="h-4 w-4 text-slate-400" aria-hidden /><dt className="text-slate-500">{d.expires}:</dt>
                <dd className="font-semibold text-slate-800 dark:text-slate-100">{tool.isUnlimited ? d.unlimited : fmt(tool.expiresAt)}</dd></div>
              {tool.allowed && tool.daysLeft !== null && <div className="text-slate-600 dark:text-slate-300">{d.daysLeft(tool.daysLeft)}</div>}
            </dl>

            <div className="flex flex-wrap items-center gap-2">
              {QUICK_DAYS.map((n) => (
                <button key={n} type="button" className={chip} disabled={!!busy} onClick={() => extend(tool.toolKey, { days: n })}><Plus className="h-3.5 w-3.5" aria-hidden />{d.plusDays(n)}</button>
              ))}
              <button type="button" className={chip} disabled={!!busy} onClick={() => extend(tool.toolKey, { unlimited: true })}><InfinityIcon className="h-3.5 w-3.5" aria-hidden />{d.unlimited}</button>
              {ext && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-hidden />}
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-xs text-slate-500">{d.customDays}
                <span className="flex gap-2">
                  <input type="number" min={1} max={3650} className={`${input} w-24`} value={days[tool.toolKey] ?? ''} onChange={(e) => setDays((s) => ({ ...s, [tool.toolKey]: e.target.value }))} />
                  <button type="button" className={chip} disabled={!!busy || !(customDays >= 1)} onClick={() => extend(tool.toolKey, { days: customDays })}>{d.addDays}</button>
                </span>
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-500">{d.untilDate}
                <span className="flex gap-2">
                  <input type="datetime-local" className={input} value={until[tool.toolKey] ?? ''} onChange={(e) => setUntil((s) => ({ ...s, [tool.toolKey]: e.target.value }))} />
                  <button type="button" className={chip} disabled={!!busy || !until[tool.toolKey]} onClick={() => extend(tool.toolKey, { until: new Date(until[tool.toolKey]).toISOString() })}>{d.setDate}</button>
                </span>
              </label>
              <button
                type="button"
                disabled={!!busy || tool.status === 'revoked'}
                onClick={() => { if (window.confirm(d.revokeConfirm(tool.name))) void run(`${tool.toolKey}:revoke`, () => revokeUserToolAccess(userId, tool.toolKey)); }}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                data-testid={`tool-revoke-${tool.toolKey}`}
              >
                <ShieldOff className="h-3.5 w-3.5" aria-hidden />{d.revoke}
              </button>
            </div>
          </article>
        );
      })}

      <article className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
        <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white"><Coins className="h-4 w-4 text-amber-500" aria-hidden />{d.credits}</p>
        <p className="mt-1 text-xs text-slate-500">{d.creditBalance(data.creditBalance)}</p>
        <div className="mt-3 flex gap-2">
          <input type="number" min={1} max={10000} className={`${input} w-28`} value={credits} onChange={(e) => setCredits(e.target.value)} />
          <button type="button" className={chip} disabled={!!busy || !(Number.parseInt(credits, 10) >= 1)} onClick={() => run('credits', () => grantUserTestCredits(userId, Number.parseInt(credits, 10), data.tools[0]?.toolKey))}>
            <Plus className="h-3.5 w-3.5" aria-hidden />{d.addCredits}
          </button>
        </div>
      </article>

      {message && <p role="status" className={`text-sm ${message.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{message.text}</p>}
    </section>
  );
}
