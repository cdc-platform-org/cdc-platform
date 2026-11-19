/**
 * Educator Hub: year / thematic plan. AI drafts 5–10 themes whose hours add
 * up to weeks × hours per week (the server rebalances them exactly); the
 * teacher edits the table (rows, hours, concepts, outcomes, complex tasks),
 * sees the running total against the target and exports to Word or prints
 * (PDF via the browser's "Save as PDF"). Edits are saved back to My materials
 * with the rows in `content`, so the table can be reopened.
 */
import { useState } from 'react';
import { CalendarRange, Plus, Trash2, ArrowUp, ArrowDown } from 'lucide-react';
import { generateYearPlan, type YearPlanTheme } from '../../../../services/educatorToolsService';
import { ExportBar } from '../educatorHubShared';
import { ToolCard, ProfileSelect, GenerateButton, ErrorLine, SavedBar, useGeneration, useHubLocale, gridClass, inputClass, labelClass, type T, type ToolTabProps } from './toolKit';

export interface YearPlanRows { title: string; target: number; themes: YearPlanTheme[] }

const lines = (items: string[]) => items.join('\n');
const split = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean);
const cell = (items: string[]) => items.join('; ').replace(/\|/g, '/');

export function yearPlanToMarkdown(t: T, plan: YearPlanRows): string {
  const total = plan.themes.reduce((sum, th) => sum + (th.hours || 0), 0);
  return [
    `# ${plan.title}`,
    '',
    `| # | ${t('yearTheme')} | ${t('yearHours')} | ${t('yearConcepts')} | ${t('yearOutcomes')} | ${t('yearTasks')} |`,
    '|---|---|---|---|---|---|',
    ...plan.themes.map((th, i) => `| ${i + 1} | ${th.title.replace(/\|/g, '/')} | ${th.hours} | ${cell(th.concepts)} | ${cell(th.outcomes)} | ${cell(th.complexTasks)} |`),
    `| | **${t('yearTotal')}** | **${total}** | | | |`,
  ].join('\n');
}

/** Editable table; also used by My materials to reopen a saved year plan. */
export function YearPlanEditor({ t, plan, onChange }: { t: T; plan: YearPlanRows; onChange: (plan: YearPlanRows) => void }) {
  const total = plan.themes.reduce((sum, th) => sum + (th.hours || 0), 0);
  const setTheme = (i: number, patch: Partial<YearPlanTheme>) => onChange({ ...plan, themes: plan.themes.map((th, j) => (j === i ? { ...th, ...patch } : th)) });
  const move = (i: number, d: -1 | 1) => {
    const themes = [...plan.themes];
    const j = i + d;
    if (j < 0 || j >= themes.length) return;
    [themes[i], themes[j]] = [themes[j], themes[i]];
    onChange({ ...plan, themes });
  };
  const area = 'w-full min-w-[140px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900/40 px-2 py-1.5 text-xs leading-snug focus:outline-none focus:ring-2 focus:ring-cyan-500/40';
  return (
    <div className="no-print" data-testid="year-plan-editor">
      <input className={`${inputClass} font-black mb-3`} value={plan.title} onChange={e => onChange({ ...plan, title: e.target.value })} aria-label={t('yearPlanTitleLabel')} />
      <p className="mb-2 text-xs text-cdc-muted">{t('yearEditHint')}</p>
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 text-[11px] font-black uppercase tracking-wide text-cdc-muted">
            <tr>
              <th className="p-2 w-8">#</th><th className="p-2">{t('yearTheme')}</th><th className="p-2 w-20">{t('yearHours')}</th>
              <th className="p-2">{t('yearConcepts')}</th><th className="p-2">{t('yearOutcomes')}</th><th className="p-2">{t('yearTasks')}</th><th className="p-2 w-24" />
            </tr>
          </thead>
          <tbody>
            {plan.themes.map((th, i) => (
              <tr key={i} className="border-t border-slate-200 dark:border-slate-800 align-top">
                <td className="p-2 font-bold text-cdc-muted">{i + 1}</td>
                <td className="p-2"><textarea rows={3} className={area} value={th.title} onChange={e => setTheme(i, { title: e.target.value })} aria-label={`${t('yearTheme')} ${i + 1}`} /></td>
                <td className="p-2"><input type="number" min={0} max={500} className={`${area} min-w-[60px]`} value={th.hours} onChange={e => setTheme(i, { hours: Math.max(0, Number(e.target.value) || 0) })} aria-label={`${t('yearHours')} ${i + 1}`} /></td>
                <td className="p-2"><textarea rows={4} className={area} value={lines(th.concepts)} onChange={e => setTheme(i, { concepts: split(e.target.value) })} /></td>
                <td className="p-2"><textarea rows={4} className={area} value={lines(th.outcomes)} onChange={e => setTheme(i, { outcomes: split(e.target.value) })} /></td>
                <td className="p-2"><textarea rows={4} className={area} value={lines(th.complexTasks)} onChange={e => setTheme(i, { complexTasks: split(e.target.value) })} /></td>
                <td className="p-2">
                  <div className="flex gap-1">
                    <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t('yearMoveUp')} className="inline-flex h-10 w-10 items-center justify-center rounded bg-slate-100 dark:bg-slate-800 border-none cursor-pointer disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" aria-hidden /></button>
                    <button type="button" onClick={() => move(i, 1)} disabled={i === plan.themes.length - 1} aria-label={t('yearMoveDown')} className="inline-flex h-10 w-10 items-center justify-center rounded bg-slate-100 dark:bg-slate-800 border-none cursor-pointer disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" aria-hidden /></button>
                    <button type="button" onClick={() => onChange({ ...plan, themes: plan.themes.filter((_, j) => j !== i) })} aria-label={t('yearRemoveRow')} className="inline-flex h-10 w-10 items-center justify-center rounded bg-rose-50 dark:bg-rose-950/40 text-rose-600 border-none cursor-pointer"><Trash2 className="w-3.5 h-3.5" aria-hidden /></button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => onChange({ ...plan, themes: [...plan.themes, { title: '', hours: 0, concepts: [], outcomes: [], complexTasks: [] }] })}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold border-none cursor-pointer">
          <Plus className="w-3.5 h-3.5" aria-hidden />{t('yearAddRow')}
        </button>
        <span data-testid="year-total" className={`text-xs font-black ${total === plan.target ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
          {t('yearTotalOf', { total, target: plan.target })}
        </span>
      </div>
    </div>
  );
}

/** Read-only table that only shows up when printing (inputs print badly). */
export function YearPlanPrint({ t, plan }: { t: T; plan: YearPlanRows }) {
  const total = plan.themes.reduce((sum, th) => sum + (th.hours || 0), 0);
  return (
    <div className="print-only">
      <h1 style={{ fontSize: 18, fontWeight: 800, marginBottom: 8 }}>{plan.title}</h1>
      <table className="print-table">
        <thead><tr><th>#</th><th>{t('yearTheme')}</th><th>{t('yearHours')}</th><th>{t('yearConcepts')}</th><th>{t('yearOutcomes')}</th><th>{t('yearTasks')}</th></tr></thead>
        <tbody>
          {plan.themes.map((th, i) => (
            <tr key={i}><td>{i + 1}</td><td>{th.title}</td><td>{th.hours}</td><td>{th.concepts.join('; ')}</td><td>{th.outcomes.join('; ')}</td><td>{th.complexTasks.join('; ')}</td></tr>
          ))}
          <tr><td /><td><strong>{t('yearTotal')}</strong></td><td><strong>{total}</strong></td><td /><td /><td /></tr>
        </tbody>
      </table>
    </div>
  );
}

export default function YearPlanTab({ t, hasAccess, onAccessChange, onOpenMaterials }: ToolTabProps) {
  const { language, defaultProfile } = useHubLocale();
  const [form, setForm] = useState({ profileId: defaultProfile, subject: '', grade: '', weeks: 34, hoursPerWeek: 2, notes: '' });
  const [plan, setPlan] = useState<YearPlanRows | null>(null);
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const gen = useGeneration(t, onAccessChange);
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }));
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));

  const generate = async () => {
    const res = await gen.run(() => generateYearPlan({ profileId: form.profileId, language, subject: form.subject, grade: form.grade, weeks: form.weeks, hoursPerWeek: form.hoursPerWeek, notes: form.notes || undefined }));
    if (res) { setPlan({ title: res.data.title, target: res.data.totalHours, themes: res.data.themes }); setMaterialId(res.materialId); setDirty(false); }
  };
  const markdown = plan ? yearPlanToMarkdown(t, plan) : '';

  return (
    <ToolCard icon={CalendarRange} title={t('yearTitle')} intro={t('yearIntro')}>
      <div className={gridClass}>
        <ProfileSelect t={t} value={form.profileId} onChange={profileId => set({ profileId })} disabled={!hasAccess} />
        <div>
          <label className={labelClass}>{t('toolsSubject')}</label>
          <input aria-label={t('toolsSubject')} className={inputClass} value={form.subject} onChange={e => set({ subject: e.target.value })} placeholder={t('yearSubjectPlaceholder')} disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('toolsGrade')}</label>
          <input aria-label={t('toolsGrade')} className={inputClass} value={form.grade} onChange={e => set({ grade: e.target.value })} placeholder="7" disabled={!hasAccess} />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>{t('yearWeeks')}</label>
            <input aria-label={t('yearWeeks')} type="number" min={4} max={45} className={inputClass} value={form.weeks} onChange={e => set({ weeks: clamp(Number(e.target.value), 4, 45) })} disabled={!hasAccess} />
          </div>
          <div>
            <label className={labelClass}>{t('yearHoursPerWeek')}</label>
            <input aria-label={t('yearHoursPerWeek')} type="number" min={1} max={12} className={inputClass} value={form.hoursPerWeek} onChange={e => set({ hoursPerWeek: clamp(Number(e.target.value), 1, 12) })} disabled={!hasAccess} />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>{t('yearNotes')}</label>
          <textarea aria-label={t('yearNotes')} rows={2} className={inputClass} value={form.notes} onChange={e => set({ notes: e.target.value })} placeholder={t('yearNotesPlaceholder')} disabled={!hasAccess} />
          <p className="mt-1 text-[11px] text-cdc-muted">{t('yearHoursHint', { total: form.weeks * form.hoursPerWeek })}</p>
        </div>
      </div>
      <GenerateButton busy={gen.busy} disabled={!hasAccess || !form.subject.trim() || !form.grade.trim()} onClick={generate} icon={CalendarRange} label={t('yearGenerate')} busyLabel={t('toolsGenerating')} />
      <ErrorLine error={gen.error} />

      <div id="print-yearplan" className="mt-6">
        {plan ? (
          <>
            <YearPlanEditor t={t} plan={plan} onChange={next => { setPlan(next); setDirty(true); }} />
            <YearPlanPrint t={t} plan={plan} />
            <SavedBar t={t} materialId={materialId} dirty={dirty} getPatch={() => ({ title: plan.title, body: markdown, content: { plan } })} onSaved={() => setDirty(false)} onOpenMaterials={onOpenMaterials} />
            <div className="no-print"><ExportBar t={t} sections={[{ heading: t('yearTitle'), body: markdown }]} filenameBase="year-plan" printAreaId="print-yearplan" /></div>
          </>
        ) : <p className="text-sm text-slate-400 dark:text-slate-500 italic no-print">{t('yearEmpty')}</p>}
      </div>
    </ToolCard>
  );
}
