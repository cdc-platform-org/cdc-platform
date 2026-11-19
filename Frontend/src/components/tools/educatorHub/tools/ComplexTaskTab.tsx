/**
 * Educator Hub: complex task generator (კომპლექსური დავალება). Structure
 * follows the Georgian National Curriculum (task statement, target concepts,
 * key questions, sub-concepts, staged supporting activities, product,
 * criteria); other countries get the same shape adapted to their curriculum.
 * API: services/educatorToolsService.ts → Backend educatorToolsService.
 */
import { useState } from 'react';
import { Layers } from 'lucide-react';
import RichTextEditor from '../../../shared/RichTextEditor';
import { generateComplexTask } from '../../../../services/educatorToolsService';
import { ExportBar } from '../educatorHubShared';
import { ToolCard, ProfileSelect, GenerateButton, ErrorLine, SavedBar, useGeneration, useHubLocale, gridClass, inputClass, labelClass, type ToolTabProps } from './toolKit';

export default function ComplexTaskTab({ t, hasAccess, onAccessChange, onOpenMaterials }: ToolTabProps) {
  const { language, defaultProfile } = useHubLocale();
  const [form, setForm] = useState({ profileId: defaultProfile, subject: '', grade: '', topic: '', issues: '', outcomes: '', product: '', days: 5 });
  const [result, setResult] = useState<{ title: string; body: string; materialId: string | null } | null>(null);
  const [dirty, setDirty] = useState(false);
  const gen = useGeneration(t, onAccessChange);
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }));
  const ready = form.subject.trim() && form.grade.trim() && form.topic.trim().length >= 2;

  const generate = async () => {
    const res = await gen.run(() => generateComplexTask({
      profileId: form.profileId, language, subject: form.subject, grade: form.grade, topic: form.topic,
      issues: form.issues || undefined, outcomes: form.outcomes || undefined, product: form.product || undefined, days: form.days,
    }));
    if (res) { setResult({ title: res.data.title, body: res.data.markdown, materialId: res.materialId }); setDirty(false); }
  };

  return (
    <ToolCard icon={Layers} title={t('complexTitle')} intro={t('complexIntro')}>
      <div className={gridClass}>
        <ProfileSelect t={t} value={form.profileId} onChange={profileId => set({ profileId })} disabled={!hasAccess} />
        <div>
          <label className={labelClass}>{t('toolsSubject')}</label>
          <input aria-label={t('toolsSubject')} className={inputClass} value={form.subject} onChange={e => set({ subject: e.target.value })} placeholder={t('complexSubjectPlaceholder')} disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('toolsGrade')}</label>
          <input aria-label={t('toolsGrade')} className={inputClass} value={form.grade} onChange={e => set({ grade: e.target.value })} placeholder="8" disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('complexDays')}</label>
          <input aria-label={t('complexDays')} type="number" min={1} max={30} className={inputClass} value={form.days} onChange={e => set({ days: Math.min(30, Math.max(1, Number(e.target.value) || 1)) })} disabled={!hasAccess} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>{t('complexTopic')}</label>
          <input aria-label={t('complexTopic')} className={inputClass} value={form.topic} onChange={e => set({ topic: e.target.value })} placeholder={t('complexTopicPlaceholder')} disabled={!hasAccess} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>{t('complexIssues')}</label>
          <textarea aria-label={t('complexIssues')} rows={2} className={inputClass} value={form.issues} onChange={e => set({ issues: e.target.value })} placeholder={t('complexIssuesPlaceholder')} disabled={!hasAccess} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>{t('complexOutcomes')}</label>
          <textarea aria-label={t('complexOutcomes')} rows={2} className={inputClass} value={form.outcomes} onChange={e => set({ outcomes: e.target.value })} placeholder={t('complexOutcomesPlaceholder')} disabled={!hasAccess} />
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>{t('complexProduct')}</label>
          <input aria-label={t('complexProduct')} className={inputClass} value={form.product} onChange={e => set({ product: e.target.value })} placeholder={t('complexProductPlaceholder')} disabled={!hasAccess} />
        </div>
      </div>
      <GenerateButton busy={gen.busy} disabled={!hasAccess || !ready} onClick={generate} icon={Layers} label={t('complexGenerate')} busyLabel={t('toolsGenerating')} />
      <ErrorLine error={gen.error} />

      <div id="print-complex" className="mt-6">
        {result ? (
          <>
            <RichTextEditor value={result.body} onChange={body => { setResult({ ...result, body }); setDirty(true); }} rows={22} />
            <SavedBar t={t} materialId={result.materialId} dirty={dirty} getPatch={() => ({ body: result.body })} onSaved={() => setDirty(false)} onOpenMaterials={onOpenMaterials} />
            <div className="no-print"><ExportBar t={t} sections={[{ heading: t('complexTitle'), body: result.body }]} filenameBase="complex-task" printAreaId="print-complex" /></div>
          </>
        ) : <p className="text-sm text-slate-400 dark:text-slate-500 italic no-print">{t('complexEmpty')}</p>}
      </div>
    </ToolCard>
  );
}
