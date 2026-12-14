// Book Studio "Costs & Caps" tab: spend today/month and the editable caps (owner defaults: $50/day, $400/month;
// only the Book Engine is on). Saving needs SUPER_ADMIN; the backend audits every change.
// The parent remounts this tab (key) when the saved settings change, so the draft is just initial state.
import { useState } from 'react';
import { StudioModuleKey, StudioOverview, StudioSettings, updateSettings } from '../../services/bookStudioService';
import type { StudioCopy } from './copy';

interface Props {
  copy: StudioCopy;
  overview: StudioOverview;
  locale: string | undefined;
  canEdit: boolean;
  onChanged: () => Promise<void>;
}

export default function CostsTab({ copy, overview, locale, canEdit, onChanged }: Props) {
  const [draft, setDraft] = useState<StudioSettings>(overview.settings);
  const [message, setMessage] = useState('');

  const num = (v: string) => (Number.isFinite(Number(v)) && v !== '' ? Math.max(0, Number(v)) : 0);
  const setModule = (key: StudioModuleKey, patch: Partial<{ enabled: boolean; capUsd: number }>) =>
    setDraft((d) => ({ ...d, modules: { ...d.modules, [key]: { ...d.modules[key], ...patch } } }));

  async function save() {
    setMessage('');
    try {
      await updateSettings({
        dailyCapUsd: draft.dailyCapUsd,
        monthlyCapUsd: draft.monthlyCapUsd,
        projectCapEnUsd: draft.projectCapEnUsd,
        projectCapKaUsd: draft.projectCapKaUsd,
        modules: draft.modules,
      });
      setMessage(copy.saved);
      await onChanged();
    } catch {
      setMessage(copy.saveFailed);
    }
  }

  const field = 'w-28 rounded-lg border border-gray-300 px-2 py-1 text-sm disabled:bg-gray-100';
  const money = (n: number) => `$${n.toFixed(2)}`;
  return (
    <div className="space-y-4 max-w-3xl">
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4"><div className="text-xs text-gray-500">{copy.costs.today}</div><div className="text-2xl font-bold">{money(overview.spend.todayUsd)} <span className="text-sm font-normal text-gray-500">/ ${draft.dailyCapUsd}</span></div></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><div className="text-xs text-gray-500">{copy.costs.month}</div><div className="text-2xl font-bold">{money(overview.spend.monthUsd)} <span className="text-sm font-normal text-gray-500">/ ${draft.monthlyCapUsd}</span></div></div>
      </div>
      <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
        {([['dailyCapUsd', copy.costs.daily], ['monthlyCapUsd', copy.costs.monthly], ['projectCapEnUsd', copy.costs.capEn], ['projectCapKaUsd', copy.costs.capKa]] as const).map(([key, label]) => (
          <label key={key} className="flex items-center justify-between gap-3 text-sm text-gray-700">{label}
            <input type="number" min={0} step="1" className={field} disabled={!canEdit} value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: num(e.target.value) })} />
          </label>
        ))}
        <div className="border-t pt-3">
          <div className="mb-2 text-sm font-semibold text-gray-800">{copy.costs.modules}</div>
          {overview.modules.map((m) => (
            <div key={m.key} className="flex items-center justify-between gap-3 py-1 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" disabled={!canEdit} checked={draft.modules[m.key].enabled} onChange={(e) => setModule(m.key, { enabled: e.target.checked })} />
                {locale === 'en' ? m.labelEn : m.labelKa} <span className="text-xs text-gray-400">({copy.phase(m.phase)})</span></label>
              <input type="number" min={0} step="1" aria-label={`${m.labelEn} cap`} className={field} disabled={!canEdit} value={draft.modules[m.key].capUsd} onChange={(e) => setModule(m.key, { capUsd: num(e.target.value) })} />
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-500">{copy.costs.rule}</p>
        {!canEdit && <p className="text-xs text-amber-700">{copy.costs.superOnly}</p>}
        <div className="flex items-center gap-3">
          <button type="button" disabled={!canEdit} onClick={save} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-40">{copy.costs.save}</button>
          {message && <span role="status" className="text-sm text-gray-600">{message}</span>}
        </div>
      </div>
    </div>
  );
}
