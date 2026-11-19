/**
 * Shared pieces of the newer Educator Hub tools (complex task, year plan,
 * worksheet, journal comments, My materials): the generation hook with the
 * hub's trial/quota error mapping, the country-curriculum select, the card
 * shell, the generate button and the "saved to My materials" bar.
 * Older modules keep their state in pages/dashboard/tools/educator-hub.tsx;
 * these tabs own their state so that page stays small.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/router';
import { Check, Loader2, Save, type LucideIcon } from 'lucide-react';
import type { TFunction } from 'i18next';
import { getCurriculumProfiles, defaultProfileId, type CurriculumProfile } from '../../../../services/educatorEssayService';
import { educatorLanguageFor } from '../../../../services/educatorHubService';
import { updateMaterial } from '../../../../services/educatorToolsService';
import { extractErrorMessage, inputClass, labelClass, optionClass } from '../educatorHubShared';

export type T = TFunction<'educatorHub', undefined>;
export interface ToolTabProps { t: T; hasAccess: boolean; onAccessChange: () => void; onOpenMaterials?: () => void }

const LOCK_CODES = ['TOOL_LOCKED', 'TRIAL_LIMIT_REACHED', 'TRIAL_EXPIRED', 'QUOTA_EXCEEDED', 'VIP_REQUIRED'];

/** Runs a generation; maps trial/quota errors to the hub's messages and refreshes access + the meter. */
export function useGeneration(t: T, onAccessChange: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async <R,>(work: () => Promise<R>): Promise<R | null> => {
    setBusy(true);
    setError(null);
    try {
      const result = await work();
      onAccessChange(); // usage meter + trial counter
      return result;
    } catch (err) {
      const { message, code } = extractErrorMessage(err, t('genericError'), t);
      if (code && LOCK_CODES.includes(code)) onAccessChange();
      const known: Record<string, string> = { TRIAL_LIMIT_REACHED: t('errTrialLimit'), TRIAL_EXPIRED: t('errTrialExpired'), TOOL_LOCKED: t('errLocked'), QUOTA_EXCEEDED: t('errQuota') };
      setError((code && known[code]) || message);
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** Output language follows the site locale; the curriculum defaults to the locale's country. */
export function useHubLocale() {
  const router = useRouter();
  return { language: educatorLanguageFor(router.locale), defaultProfile: defaultProfileId(router.locale) };
}

export function ProfileSelect({ t, value, onChange, disabled }: { t: T; value: string; onChange: (id: string) => void; disabled?: boolean }) {
  const [profiles, setProfiles] = useState<CurriculumProfile[]>([]);
  useEffect(() => { getCurriculumProfiles().then(setProfiles).catch(() => setProfiles([])); }, []);
  return (
    <div>
      <label className={labelClass}>{t('toolsCountryLabel')}</label>
      <select aria-label={t('toolsCountryLabel')} className={inputClass} value={value} onChange={e => onChange(e.target.value)} disabled={disabled || profiles.length === 0}>
        {profiles.length === 0 && <option className={optionClass} value={value}>{value}</option>}
        {profiles.map(p => <option key={p.id} className={optionClass} value={p.id}>{p.name}</option>)}
      </select>
    </div>
  );
}

export function ToolCard({ icon: Icon, title, intro, children }: { icon: LucideIcon; title: string; intro: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 sm:p-6">
      <div className="no-print mb-4">
        <h2 className="flex items-center gap-2 text-lg font-black text-cdc-ink"><Icon className="w-5 h-5 text-cdc-primary-ink" aria-hidden />{title}</h2>
        <p className="mt-1 text-sm text-cdc-muted">{intro}</p>
      </div>
      {children}
    </div>
  );
}

export function GenerateButton({ busy, disabled, onClick, icon: Icon, label, busyLabel }: { busy: boolean; disabled: boolean; onClick: () => void; icon: LucideIcon; label: string; busyLabel: string }) {
  return (
    <button type="button" disabled={disabled || busy} onClick={onClick}
      className="no-print inline-flex items-center gap-2 bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-black text-sm px-6 py-3 rounded-xl border-none cursor-pointer hover:shadow-lg hover:shadow-cyan-500/30 transition-all disabled:opacity-50">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Icon className="w-4 h-4" aria-hidden />}
      {busy ? busyLabel : label}
    </button>
  );
}

export function ErrorLine({ error }: { error: string | null }) {
  return error ? <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 mt-3 no-print">{error}</p> : null;
}

/**
 * "Saved to My materials" + a button that writes the teacher's edits back.
 * `dirty` is true once the result was edited after the last save.
 */
export function SavedBar({ t, materialId, dirty, getPatch, onSaved, onOpenMaterials }: {
  t: T; materialId: string | null; dirty: boolean; getPatch: () => { title?: string; body?: string; content?: unknown }; onSaved: () => void; onOpenMaterials?: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!materialId) return null;
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try { await updateMaterial(materialId, getPatch()); onSaved(); } catch { setFailed(true); } finally { setSaving(false); }
  };
  return (
    <div className="no-print mt-3 flex flex-wrap items-center gap-2 text-xs text-cdc-muted" data-testid="saved-bar">
      <span className="inline-flex items-center gap-1 font-bold text-emerald-700 dark:text-emerald-400"><Check className="w-3.5 h-3.5" aria-hidden />{t('toolsSavedToMaterials')}</span>
      {onOpenMaterials && <button type="button" onClick={onOpenMaterials} className="inline-flex min-h-[44px] items-center font-bold text-cdc-primary-ink underline bg-transparent border-none cursor-pointer p-0">{t('toolsOpenMaterials')}</button>}
      {dirty && (
        <button type="button" onClick={save} disabled={saving} className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-cdc-primary px-3 py-2 font-bold text-white border-none cursor-pointer disabled:opacity-50">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Save className="w-3.5 h-3.5" aria-hidden />}{t('toolsSaveChanges')}
        </button>
      )}
      {failed && <span className="text-rose-600">{t('genericError')}</span>}
    </div>
  );
}

export const gridClass = 'grid sm:grid-cols-2 gap-4 mb-4 no-print';
export { inputClass, labelClass, optionClass };
