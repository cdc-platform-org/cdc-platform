/**
 * Educator Hub — essay assignment creator form: country profile, grade band,
 * assignment type (single / choice / comparative / argumentative / text
 * analysis), works list, topic, word range and the editable rubric.
 * State lives in EssayAssignmentsTab; this file is presentation only.
 */
import { BookOpen, Columns2, FileText, Info, ListChecks, Plus, Scale, Trash2 } from 'lucide-react';
import type { TFunction } from 'i18next';
import type { CurriculumProfile, EssayCriterion, EssayType, EssayWork } from '../../../../services/educatorEssayService';
import { inputClass, labelClass, optionClass } from '../educatorHubShared';

export const ESSAY_TYPE_META: { type: EssayType; icon: typeof FileText }[] = [
  { type: 'SINGLE', icon: FileText },
  { type: 'CHOICE', icon: ListChecks },
  { type: 'COMPARATIVE', icon: Columns2 },
  { type: 'ARGUMENTATIVE', icon: Scale },
  { type: 'TEXT_ANALYSIS', icon: BookOpen },
];

export const WORK_LIMITS: Record<EssayType, { min: number; max: number }> = {
  SINGLE: { min: 0, max: 1 }, CHOICE: { min: 2, max: 5 }, COMPARATIVE: { min: 2, max: 2 }, ARGUMENTATIVE: { min: 0, max: 1 }, TEXT_ANALYSIS: { min: 0, max: 1 },
};

export interface EssayFormState {
  profileId: string;
  gradeBandId: string;
  grade: string;
  subject: string;
  type: EssayType;
  works: EssayWork[];
  topic: string;
  wordMin: number;
  wordMax: number;
  criteria: EssayCriterion[];
  teacherNotes: string;
}

interface Props {
  t: TFunction<'educatorHub', undefined>;
  profiles: CurriculumProfile[];
  profile: CurriculumProfile | undefined;
  form: EssayFormState;
  disabled: boolean;
  onChange: (patch: Partial<EssayFormState>) => void;
  onProfileChange: (profileId: string) => void;
  onTypeChange: (type: EssayType) => void;
}

export default function EssayAssignmentForm({ t, profiles, profile, form, disabled, onChange, onProfileChange, onTypeChange }: Props) {
  const limits = WORK_LIMITS[form.type];
  const total = form.criteria.reduce((sum, c) => sum + (Number(c.points) || 0), 0);
  const setWork = (i: number, patch: Partial<EssayWork>) => onChange({ works: form.works.map((w, j) => (j === i ? { ...w, ...patch } : w)) });
  const setCriterion = (i: number, patch: Partial<EssayCriterion>) => onChange({ criteria: form.criteria.map((c, j) => (j === i ? { ...c, ...patch } : c)) });

  return (
    <div className="space-y-6 no-print" data-testid="essay-form">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className={labelClass} htmlFor="essay-profile">{t('essayProfileLabel')}</label>
          <select id="essay-profile" className={inputClass} value={form.profileId} disabled={disabled} onChange={e => onProfileChange(e.target.value)}>
            {profiles.map(p => <option key={p.id} className={optionClass} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="essay-band">{t('essayGradeBandLabel')}</label>
          <select id="essay-band" className={inputClass} value={form.gradeBandId} disabled={disabled} onChange={e => {
            const band = profile?.gradeBands.find(b => b.id === e.target.value);
            onChange({ gradeBandId: e.target.value, ...(band ? { wordMin: band.words.min, wordMax: band.words.max } : {}) });
          }}>
            {profile?.gradeBands.map(b => <option key={b.id} className={optionClass} value={b.id}>{b.label}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass} htmlFor="essay-grade">{t('essayGradeLabel')}</label>
          <input id="essay-grade" className={inputClass} value={form.grade} maxLength={20} disabled={disabled} onChange={e => onChange({ grade: e.target.value })} placeholder="11" />
        </div>
        <div>
          <label className={labelClass} htmlFor="essay-subject">{t('essaySubjectLabel')}</label>
          <input id="essay-subject" className={inputClass} value={form.subject} maxLength={120} disabled={disabled} onChange={e => onChange({ subject: e.target.value })} />
        </div>
      </div>
      {profile && (
        <p className="flex items-start gap-2 rounded-xl border border-cyan-200 dark:border-cyan-500/30 bg-cyan-50 dark:bg-cyan-500/10 px-3 py-2 text-xs text-cyan-900 dark:text-cyan-200">
          <Info className="w-4 h-4 mt-0.5 shrink-0" aria-hidden />
          <span>{t('essayProfileGuidance', { scale: profile.scale.label })}</span>
        </p>
      )}

      <div>
        <p className={labelClass}>{t('essayTypeLabel')}</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2" role="radiogroup" aria-label={t('essayTypeLabel')}>
          {ESSAY_TYPE_META.map(({ type, icon: Icon }) => (
            <button key={type} type="button" role="radio" aria-checked={form.type === type} disabled={disabled} onClick={() => onTypeChange(type)} data-testid={`essay-type-${type}`}
              className={`text-left rounded-xl border p-3 transition-colors ${form.type === type ? 'border-cyan-500 bg-cyan-50 dark:bg-cyan-500/10' : 'border-slate-200 dark:border-slate-700 hover:border-cyan-400'}`}>
              <span className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white"><Icon className="w-4 h-4 text-cyan-600 dark:text-cyan-400" aria-hidden />{t(`essayType_${type}`)}</span>
              <span className="mt-1 block text-[11px] leading-snug text-slate-500 dark:text-slate-400">{t(`essayTypeDesc_${type}`)}</span>
            </button>
          ))}
        </div>
      </div>

      {limits.max > 0 && (
        <div>
          <p className={labelClass}>{form.type === 'CHOICE' ? t('essayWorksChoiceLabel') : form.type === 'COMPARATIVE' ? t('essayWorksCompareLabel') : t('essayWorkOptionalLabel')}</p>
          <div className="space-y-2">
            {form.works.map((work, i) => (
              // Phones: title and author stack, so neither placeholder is cut to "სათაურ…".
              <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)_auto] sm:grid-cols-[auto_1fr_1fr_auto] items-center gap-2">
                <span className="w-6 text-center text-xs font-black text-slate-400">{i + 1}</span>
                <div className="contents max-sm:grid max-sm:w-full max-sm:gap-2">
                <input className={inputClass} value={work.title} maxLength={200} disabled={disabled} onChange={e => setWork(i, { title: e.target.value })} placeholder={t('essayWorkTitlePlaceholder')} aria-label={t('essayWorkTitlePlaceholder')} />
                <input className={inputClass} value={work.author ?? ''} maxLength={120} disabled={disabled} onChange={e => setWork(i, { author: e.target.value })} placeholder={t('essayWorkAuthorPlaceholder')} aria-label={t('essayWorkAuthorPlaceholder')} />
                </div>
                <button type="button" disabled={disabled || form.works.length <= limits.min} onClick={() => onChange({ works: form.works.filter((_, j) => j !== i) })}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-30" aria-label={t('essayRemove')}><Trash2 className="w-4 h-4" aria-hidden /></button>
              </div>
            ))}
          </div>
          {form.works.length < limits.max && (
            <button type="button" disabled={disabled} onClick={() => onChange({ works: [...form.works, { title: '', author: '' }] })} className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-400">
              <Plus className="w-4 h-4" aria-hidden />{t('essayAddWork')}
            </button>
          )}
        </div>
      )}

      <div>
        <label className={labelClass} htmlFor="essay-topic">{t(`essayTopicLabel_${form.type}`)}</label>
        <textarea id="essay-topic" rows={2} className={inputClass} value={form.topic} maxLength={1000} disabled={disabled} onChange={e => onChange({ topic: e.target.value })} placeholder={t(`essayTopicPlaceholder_${form.type}`)} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div>
          <label className={labelClass} htmlFor="essay-wmin">{t('essayWordMin')}</label>
          <input id="essay-wmin" type="number" min={30} max={5000} className={inputClass} value={form.wordMin} disabled={disabled} onChange={e => onChange({ wordMin: Number(e.target.value) })} />
        </div>
        <div>
          <label className={labelClass} htmlFor="essay-wmax">{t('essayWordMax')}</label>
          <input id="essay-wmax" type="number" min={30} max={6000} className={inputClass} value={form.wordMax} disabled={disabled} onChange={e => onChange({ wordMax: Number(e.target.value) })} />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className={labelClass}>{t('essayRubricLabel')}</p>
          <span className="text-xs font-bold text-slate-500">{t('essayRubricTotal', { total })}</span>
        </div>
        <div className="space-y-2">
          {form.criteria.map((c, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,1fr)_4rem_2.75rem] sm:grid-cols-[1fr_2fr_80px_auto] items-start gap-2">
              <input className={inputClass} value={c.label} maxLength={120} disabled={disabled} onChange={e => setCriterion(i, { label: e.target.value })} aria-label={t('essayCriterionName')} />
              <input className={`${inputClass} hidden sm:block`} value={c.descriptor ?? ''} maxLength={500} disabled={disabled} onChange={e => setCriterion(i, { descriptor: e.target.value })} aria-label={t('essayCriterionDescriptor')} />
              <input type="number" min={1} max={100} className={inputClass} value={c.points} disabled={disabled} onChange={e => setCriterion(i, { points: Number(e.target.value) })} aria-label={t('essayCriterionPoints')} />
              <button type="button" disabled={disabled || form.criteria.length <= 1} onClick={() => onChange({ criteria: form.criteria.filter((_, j) => j !== i) })} className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-30" aria-label={t('essayRemove')}><Trash2 className="w-4 h-4" aria-hidden /></button>
            </div>
          ))}
        </div>
        {form.criteria.length < 8 && (
          <button type="button" disabled={disabled} onClick={() => onChange({ criteria: [...form.criteria, { label: '', points: 1 }] })} className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-400">
            <Plus className="w-4 h-4" aria-hidden />{t('essayAddCriterion')}
          </button>
        )}
      </div>

      <div>
        <label className={labelClass} htmlFor="essay-notes">{t('essayTeacherNotes')}</label>
        <textarea id="essay-notes" rows={2} className={inputClass} value={form.teacherNotes} maxLength={2000} disabled={disabled} onChange={e => onChange({ teacherNotes: e.target.value })} placeholder={t('essayTeacherNotesPlaceholder')} />
      </div>
    </div>
  );
}
