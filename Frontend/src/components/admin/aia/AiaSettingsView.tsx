// Admin -> AIA -> Settings: the AI mentor's daily caps per student (paid and trial) and the default exam pass mark.
// Data: GET / PUT /api/admin/aia/settings (Backend services/aia/aiaSettings.ts). Untouched, the values equal the old hard-coded ones.
// Every field is bounded here and again on the server; the caps are what keeps the per-student AI cost bounded.
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { getAiaSettings, saveAiaSettings, type AiaSettings } from '../../../services/adminAiaService';
import { at } from '../../../i18n/admin';

const card = 'rounded-2xl border border-slate-700/70 bg-slate-900 p-5 text-slate-100 shadow-lg shadow-black/20';
const input = 'w-28 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400';

type Group = 'mentor' | 'trial' | 'exam';
const FIELDS: { group: Group; key: string; label: string; hint: string; min: number; max: number }[] = [
  { group: 'mentor', key: 'dailyMessages', label: 'Mentor messages per day', hint: 'Chat turns per student on a paid pass or course.', min: 1, max: 500 },
  { group: 'mentor', key: 'dailyAiCalls', label: 'AI calls per day', hint: 'Task generation, grading and evaluations per student.', min: 1, max: 300 },
  { group: 'mentor', key: 'dailyEscalations', label: 'Stronger-model answers per day', hint: 'Each costs more than a normal answer. 0 turns them off.', min: 0, max: 30 },
  { group: 'trial', key: 'dailyMessages', label: 'Trial: messages per day', hint: 'While only the free 7-day trial is active.', min: 0, max: 100 },
  { group: 'trial', key: 'dailyAiCalls', label: 'Trial: AI calls per day', hint: 'While only the free 7-day trial is active.', min: 0, max: 50 },
  { group: 'exam', key: 'defaultPassMark', label: 'Default exam pass mark (%)', hint: 'Pre-filled for a NEW course exam saved without a mark. Existing exams keep theirs.', min: 50, max: 100 },
];

export default function AiaSettingsView() {
  const [saved, setSaved] = useState<AiaSettings | null>(null);
  const [draft, setDraft] = useState<AiaSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(false);
    try { const s = await getAiaSettings(); setSaved(s); setDraft(s); } catch { setLoadError(true); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <p className="text-sm text-gray-500" role="status">{at('Loading…')}</p>;
  if (loadError || !draft || !saved) {
    return (
      <div role="alert" className="flex max-w-3xl items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <span>{at('Unable to load the settings.')}</span><button type="button" onClick={load} className="font-medium underline">{at('Retry')}</button>
      </div>
    );
  }

  const get = (g: Group, k: string) => (draft[g] as Record<string, number>)[k];
  const set = (g: Group, k: string, raw: string) => { setMsg(null); setDraft({ ...draft, [g]: { ...draft[g], [k]: raw === '' ? NaN : Number(raw) } } as AiaSettings); };
  const invalid = FIELDS.some((f) => { const v = get(f.group, f.key); return !Number.isInteger(v) || v < f.min || v > f.max; });
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const save = async () => {
    setSaving(true); setMsg(null);
    try { const s = await saveAiaSettings(draft); setSaved(s); setDraft(s); setMsg({ ok: true, text: at('Saved. The new limits apply within 30 seconds.') }); }
    catch { setMsg({ ok: false, text: at('Saving failed. Please try again.') }); } finally { setSaving(false); }
  };

  const section = (g: Group, title: string) => (
    <section className={card} aria-label={title}>
      <h2 className="text-base font-bold text-white">{title}</h2>
      <div className="mt-4 space-y-4">
        {FIELDS.filter((f) => f.group === g).map((f) => {
          const v = get(f.group, f.key); const bad = !Number.isInteger(v) || v < f.min || v > f.max;
          return (
            <div key={`${f.group}-${f.key}`} className="flex flex-wrap items-center justify-between gap-3">
              <label htmlFor={`aia-${f.group}-${f.key}`} className="min-w-0 flex-1 text-sm"><span className="font-semibold">{at(f.label)}</span><span className="block text-xs text-slate-400">{at(f.hint)} ({f.min}–{f.max})</span></label>
              <input id={`aia-${f.group}-${f.key}`} type="number" inputMode="numeric" min={f.min} max={f.max} step={1} className={`${input} ${bad ? 'border-red-500' : ''}`} value={Number.isNaN(v) ? '' : v} onChange={(e) => set(f.group, f.key, e.target.value)} aria-invalid={bad} />
            </div>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-black text-gray-900">{at('AIA settings')}</h1>
        <p className="mt-1 text-sm text-gray-600">{at('Daily limits of the AI mentor and the default exam pass mark.')}</p>
      </header>
      {section('mentor', at('AI mentor: daily limits per student'))}
      {section('trial', at('Free trial limits'))}
      {section('exam', at('Exams'))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty || invalid || saving} data-testid="aia-settings-save" className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}{at('Save')}
        </button>
        {invalid && <span role="alert" className="text-sm text-red-600">{at('Every value must be a whole number inside its range.')}</span>}
        {msg && <span role={msg.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${msg.ok ? 'text-emerald-600' : 'text-red-600'}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
