/**
 * Educator Hub: printable worksheet with an answer key. The teacher picks the
 * exercise types, count and difficulty (optionally pastes source text); the
 * student sheet and the key are edited separately. Printing puts the key on
 * its own page (or leaves it out); the Word export starts the key on a new page.
 */
import { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import RichTextEditor from '../../../shared/RichTextEditor';
import MarkdownContent from '../../../shared/MarkdownContent';
import { generateWorksheet, WORKSHEET_EXERCISES, type WorksheetExercise, type WorksheetPayload } from '../../../../services/educatorToolsService';
import { ExportBar } from '../educatorHubShared';
import { ToolCard, ProfileSelect, GenerateButton, ErrorLine, SavedBar, useGeneration, useHubLocale, gridClass, inputClass, labelClass, optionClass, type ToolTabProps } from './toolKit';

export default function WorksheetTab({ t, hasAccess, onAccessChange, onOpenMaterials }: ToolTabProps) {
  const { language, defaultProfile } = useHubLocale();
  const [form, setForm] = useState({ profileId: defaultProfile, subject: '', grade: '', topic: '', count: 10, difficulty: 'MIXED' as WorksheetPayload['difficulty'], sourceText: '' });
  const [types, setTypes] = useState<WorksheetExercise[]>(['FILL_BLANK', 'MULTIPLE_CHOICE', 'MATCHING']);
  const [result, setResult] = useState<{ title: string; sheet: string; key: string; materialId: string | null } | null>(null);
  const [printKey, setPrintKey] = useState(true);
  const [dirty, setDirty] = useState(false);
  const gen = useGeneration(t, onAccessChange);
  const set = (patch: Partial<typeof form>) => setForm(prev => ({ ...prev, ...patch }));
  const toggle = (type: WorksheetExercise) => setTypes(prev => (prev.includes(type) ? prev.filter(x => x !== type) : [...prev, type]));
  const ready = form.subject.trim() && form.grade.trim() && form.topic.trim().length >= 2 && types.length > 0;

  const generate = async () => {
    const res = await gen.run(() => generateWorksheet({ profileId: form.profileId, language, subject: form.subject, grade: form.grade, topic: form.topic, exerciseTypes: types, count: form.count, difficulty: form.difficulty, sourceText: form.sourceText.trim() || undefined }));
    if (res) { setResult({ title: res.data.title, sheet: res.data.studentSheet, key: res.data.answerKey, materialId: res.materialId }); setDirty(false); }
  };
  const edit = (patch: Partial<NonNullable<typeof result>>) => { if (result) { setResult({ ...result, ...patch }); setDirty(true); } };

  return (
    <ToolCard icon={FileSpreadsheet} title={t('worksheetTitle')} intro={t('worksheetIntro')}>
      <div className={gridClass}>
        <ProfileSelect t={t} value={form.profileId} onChange={profileId => set({ profileId })} disabled={!hasAccess} />
        <div>
          <label className={labelClass}>{t('toolsSubject')}</label>
          <input aria-label={t('toolsSubject')} className={inputClass} value={form.subject} onChange={e => set({ subject: e.target.value })} placeholder={t('worksheetSubjectPlaceholder')} disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('toolsGrade')}</label>
          <input aria-label={t('toolsGrade')} className={inputClass} value={form.grade} onChange={e => set({ grade: e.target.value })} placeholder="5" disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('worksheetTopic')}</label>
          <input aria-label={t('worksheetTopic')} className={inputClass} value={form.topic} onChange={e => set({ topic: e.target.value })} placeholder={t('worksheetTopicPlaceholder')} disabled={!hasAccess} />
        </div>
        <fieldset className="sm:col-span-2">
          <legend className={labelClass}>{t('worksheetTypes')}</legend>
          <div className="flex flex-wrap gap-2">
            {WORKSHEET_EXERCISES.map(type => {
              const on = types.includes(type);
              return (
                <label key={type} className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold cursor-pointer ${on ? 'bg-cdc-primary text-white border-cdc-primary' : 'bg-cdc-surface text-cdc-ink border-cdc-border'}`}>
                  <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(type)} disabled={!hasAccess} />
                  {t(`worksheetType_${type}`)}
                </label>
              );
            })}
          </div>
        </fieldset>
        <div>
          <label className={labelClass}>{t('worksheetCount')}</label>
          <input aria-label={t('worksheetCount')} type="number" min={3} max={30} className={inputClass} value={form.count} onChange={e => set({ count: Math.min(30, Math.max(3, Number(e.target.value) || 3)) })} disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('worksheetDifficulty')}</label>
          <select aria-label={t('worksheetDifficulty')} className={inputClass} value={form.difficulty} onChange={e => set({ difficulty: e.target.value as WorksheetPayload['difficulty'] })} disabled={!hasAccess}>
            {(['EASY', 'MEDIUM', 'HARD', 'MIXED'] as const).map(d => <option key={d} className={optionClass} value={d}>{t(`worksheetDifficulty_${d}`)}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className={labelClass}>{t('worksheetSource')}</label>
          <textarea aria-label={t('worksheetSource')} rows={3} maxLength={8000} className={inputClass} value={form.sourceText} onChange={e => set({ sourceText: e.target.value })} placeholder={t('worksheetSourcePlaceholder')} disabled={!hasAccess} />
        </div>
      </div>
      <GenerateButton busy={gen.busy} disabled={!hasAccess || !ready} onClick={generate} icon={FileSpreadsheet} label={t('worksheetGenerate')} busyLabel={t('worksheetGenerating')} />
      <ErrorLine error={gen.error} />

      {result ? (
        <div className="mt-6">
          <div className="no-print grid gap-4 xl:grid-cols-2">
            <div>
              <h3 className="text-sm font-black mb-2">{t('worksheetStudentSheet')}</h3>
              <RichTextEditor value={result.sheet} onChange={sheet => edit({ sheet })} rows={22} />
            </div>
            <div>
              <h3 className="text-sm font-black mb-2">{t('worksheetAnswerKey')}</h3>
              <RichTextEditor value={result.key} onChange={key => edit({ key })} rows={22} />
            </div>
          </div>
          <label className="no-print mt-3 inline-flex min-h-[44px] items-center gap-2 text-xs font-bold text-cdc-ink cursor-pointer">
            <input type="checkbox" checked={printKey} onChange={e => setPrintKey(e.target.checked)} />{t('worksheetPrintKey')}
          </label>
          {/* Print layout: student sheet, then the key on a separate page. */}
          <div id="print-worksheet" className="print-only">
            <MarkdownContent content={result.sheet} />
            {printKey && <div className="print-page-break"><MarkdownContent content={result.key} /></div>}
          </div>
          <SavedBar t={t} materialId={result.materialId} dirty={dirty} getPatch={() => ({ body: `${result.sheet}\n\n---\n\n${result.key}`, content: { output: { title: result.title, studentSheet: result.sheet, answerKey: result.key } } })} onSaved={() => setDirty(false)} onOpenMaterials={onOpenMaterials} />
          <div className="no-print">
            <ExportBar t={t} filenameBase="worksheet" printAreaId="print-worksheet"
              sections={[{ heading: result.title, body: result.sheet }, ...(printKey ? [{ heading: t('worksheetAnswerKey'), body: result.key, pageBreak: true }] : [])]} />
          </div>
        </div>
      ) : <p className="mt-6 text-sm text-slate-400 dark:text-slate-500 italic no-print">{t('worksheetEmpty')}</p>}
    </ToolCard>
  );
}
