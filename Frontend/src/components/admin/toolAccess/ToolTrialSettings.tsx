// Admin "Tool trial settings" (pages/admin/ecosystem-tools.tsx): per ecosystem tool, switch the automatic trial
// on/off, set its days and the credits it puts in the wallet once, the tool's tutorial video link and, below it,
// the landing showcase photos (ToolShowcaseManager.tsx, saved on their own, not by the Save button).
// API: src/services/toolAccessService.ts -> Backend PUT /api/admin/tool-access/configs/:toolKey (audited).
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save, SlidersHorizontal } from 'lucide-react';
import { getToolAccessConfigs, saveToolAccessConfig, type ToolAccessSettings } from '../../../services/toolAccessService';
import { playableInstructionVideo } from '../../tools/ToolUsageRules';
import { TOOL_ACCESS_DICT } from './toolAccessDict';
import ToolShowcaseManager from './ToolShowcaseManager';

const input = 'w-24 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-sm text-slate-800 dark:text-slate-100';

export default function ToolTrialSettings({ lang }: { lang: 'ka' | 'en' }) {
  const d = TOOL_ACCESS_DICT[lang];
  const [rows, setRows] = useState<ToolAccessSettings[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try { setRows(await getToolAccessConfigs()); } catch { setMessage({ ok: false, text: d.error }); }
  }, [d.error]);
  useEffect(() => { void load(); }, [load]);

  const patch = (toolKey: string, change: Partial<ToolAccessSettings>) => setRows((list) => list?.map((r) => (r.toolKey === toolKey ? { ...r, ...change } : r)) ?? null);

  const save = async (row: ToolAccessSettings) => {
    setBusy(row.toolKey); setMessage(null);
    try {
      const video = row.tutorialVideoUrl?.trim() || null;
      // Same rule as the Backend (https + a host the player embeds or .mp4): say it here instead of a bare error.
      if (video && !playableInstructionVideo(video)) { setMessage({ ok: false, text: d.videoInvalid }); return; }
      await saveToolAccessConfig(row.toolKey, { autoTrialEnabled: row.autoTrialEnabled, defaultTrialDays: row.defaultTrialDays, trialCredits: row.trialCredits, tutorialVideoUrl: video });
      await load();
      setMessage({ ok: true, text: d.saved });
    } catch { setMessage({ ok: false, text: d.error }); } finally { setBusy(null); }
  };

  return (
    <section className="space-y-4" data-testid="tool-trial-settings">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white"><SlidersHorizontal className="h-5 w-5 text-indigo-600" aria-hidden />{d.settingsTitle}</h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-500 dark:text-slate-400">{d.settingsHint}</p>
      </div>
      {!rows ? <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{d.loading}</p> : rows.map((row) => (
        <article key={row.toolKey} className="flex flex-wrap items-end gap-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5">
          <div className="min-w-[180px]">
            <p className="font-bold text-slate-900 dark:text-white">{row.name ?? row.toolKey}</p>
            <p className="text-xs text-slate-500">{row.standaloneHost ?? row.path}{row.saved ? '' : ` · ${d.defaults}`}</p>
          </div>
          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
            <input type="checkbox" className="h-4 w-4" checked={row.autoTrialEnabled} onChange={(e) => patch(row.toolKey, { autoTrialEnabled: e.target.checked })} />{d.autoTrial}
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">{d.trialDays}
            <input type="number" min={1} max={90} className={input} value={row.defaultTrialDays} onChange={(e) => patch(row.toolKey, { defaultTrialDays: Number.parseInt(e.target.value, 10) || 0 })} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-slate-500">{d.trialCredits}
            <input type="number" min={0} max={500} className={input} value={row.trialCredits} onChange={(e) => patch(row.toolKey, { trialCredits: Number.parseInt(e.target.value, 10) || 0 })} />
          </label>
          <label className="flex w-full flex-col gap-1 text-xs text-slate-500">{d.videoUrl}
            <input type="url" inputMode="url" placeholder="https://www.youtube.com/watch?v=..." className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm text-slate-800 dark:text-slate-100" value={row.tutorialVideoUrl ?? ''} onChange={(e) => patch(row.toolKey, { tutorialVideoUrl: e.target.value })} data-testid={`tool-video-${row.toolKey}`} />
            <span>{d.videoHint}</span>
          </label>
          <ToolShowcaseManager toolKey={row.toolKey} lang={lang} />
          <button type="button" disabled={busy !== null} onClick={() => save(row)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-50">
            {busy === row.toolKey ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}{d.save}
          </button>
        </article>
      ))}
      {message && <p role="status" className={`text-sm ${message.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{message.text}</p>}
    </section>
  );
}
