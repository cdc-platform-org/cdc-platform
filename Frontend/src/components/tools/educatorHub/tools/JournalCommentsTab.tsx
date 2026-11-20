/**
 * Educator Hub: eschool journal comments. eschool.emis.ge comment fields take
 * at most 300 characters, so every comment is clamped server-side and the
 * editor here keeps a live counter. Single student or bulk (paste one student
 * per line: "Name; score; note"), each comment with its own Copy button.
 */
import { useState } from 'react';
import { MessageSquareText, Copy, Check, User, Users } from 'lucide-react';
import { generateJournalComments, JOURNAL_COMMENT_MAX, type JournalComment, type JournalStudent, type JournalTone } from '../../../../services/educatorToolsService';
import { ToolCard, ProfileSelect, GenerateButton, ErrorLine, SavedBar, useGeneration, useHubLocale, gridClass, inputClass, labelClass, optionClass, type ToolTabProps } from './toolKit';

/** "Name; score; note" (also tab- or comma-separated from a spreadsheet) → students. */
export function parseStudents(text: string): JournalStudent[] {
  return text.split('\n').map(line => line.trim()).filter(Boolean).slice(0, 40).map(line => {
    const parts = line.split(/\t|;/).map(p => p.trim());
    const [name, score, ...rest] = parts.length > 1 ? parts : line.split(',').map(p => p.trim());
    return { name: (name || '').slice(0, 80), ...(score ? { score: score.slice(0, 20) } : {}), ...(rest.length ? { note: rest.join(', ').slice(0, 300) } : {}) };
  }).filter(s => s.name);
}

function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" onClick={async () => { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
      className="inline-flex min-h-[44px] items-center gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-2 text-xs font-bold border-none cursor-pointer hover:bg-slate-200">
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden /> : <Copy className="w-3.5 h-3.5" aria-hidden />}{copied ? done : label}
    </button>
  );
}

export default function JournalCommentsTab({ t, hasAccess, onAccessChange, onOpenMaterials }: ToolTabProps) {
  const { language, defaultProfile } = useHubLocale();
  const [profileId, setProfileId] = useState(defaultProfile);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [subject, setSubject] = useState('');
  const [assignment, setAssignment] = useState('');
  const [tone, setTone] = useState<JournalTone>('WARM');
  const [single, setSingle] = useState<JournalStudent>({ name: '', score: '', note: '' });
  const [bulk, setBulk] = useState('');
  const [comments, setComments] = useState<JournalComment[] | null>(null);
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const gen = useGeneration(t, onAccessChange);

  const students = mode === 'single' ? (single.name.trim() ? [{ name: single.name.trim(), ...(single.score?.trim() ? { score: single.score.trim() } : {}), ...(single.note?.trim() ? { note: single.note.trim() } : {}) }] : []) : parseStudents(bulk);
  const generate = async () => {
    const res = await gen.run(() => generateJournalComments({ profileId, language, subject: subject || undefined, assignment: assignment || undefined, tone, students }));
    if (res) { setComments(res.data.comments); setMaterialId(res.materialId); setDirty(false); }
  };
  const allText = (comments ?? []).map(c => `${c.name}: ${c.comment}`).join('\n');
  const modeBtn = (m: typeof mode, Icon: typeof User, label: string) => (
    <button type="button" onClick={() => setMode(m)} aria-pressed={mode === m}
      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold border-none cursor-pointer ${mode === m ? 'bg-cdc-primary text-white' : 'bg-slate-100 dark:bg-slate-800 text-cdc-ink'}`}>
      <Icon className="w-3.5 h-3.5" aria-hidden />{label}
    </button>
  );

  return (
    <ToolCard icon={MessageSquareText} title={t('journalTitle')} intro={t('journalIntro')}>
      <div className="no-print mb-4 flex gap-2">{modeBtn('single', User, t('journalModeSingle'))}{modeBtn('bulk', Users, t('journalModeBulk'))}</div>
      <div className={gridClass}>
        <ProfileSelect t={t} value={profileId} onChange={setProfileId} disabled={!hasAccess} />
        <div>
          <label className={labelClass}>{t('journalTone')}</label>
          <select aria-label={t('journalTone')} className={inputClass} value={tone} onChange={e => setTone(e.target.value as JournalTone)} disabled={!hasAccess}>
            {(['WARM', 'NEUTRAL', 'FORMAL'] as const).map(x => <option key={x} className={optionClass} value={x}>{t(`journalTone_${x}`)}</option>)}
          </select>
        </div>
        <div>
          <label className={labelClass}>{t('toolsSubject')}</label>
          <input aria-label={t('toolsSubject')} className={inputClass} value={subject} onChange={e => setSubject(e.target.value)} placeholder={t('journalSubjectPlaceholder')} disabled={!hasAccess} />
        </div>
        <div>
          <label className={labelClass}>{t('journalAssignment')}</label>
          <input aria-label={t('journalAssignment')} className={inputClass} value={assignment} onChange={e => setAssignment(e.target.value)} placeholder={t('journalAssignmentPlaceholder')} disabled={!hasAccess} />
        </div>
        {mode === 'single' ? (
          <>
            <div>
              <label className={labelClass}>{t('journalStudentName')}</label>
              <input aria-label={t('journalStudentName')} className={inputClass} value={single.name} maxLength={80} onChange={e => setSingle({ ...single, name: e.target.value })} disabled={!hasAccess} />
            </div>
            <div>
              <label className={labelClass}>{t('journalScore')}</label>
              <input aria-label={t('journalScore')} className={inputClass} value={single.score} maxLength={20} onChange={e => setSingle({ ...single, score: e.target.value })} placeholder="8" disabled={!hasAccess} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelClass}>{t('journalNote')}</label>
              <textarea aria-label={t('journalNote')} rows={2} maxLength={300} className={inputClass} value={single.note} onChange={e => setSingle({ ...single, note: e.target.value })} placeholder={t('journalNotePlaceholder')} disabled={!hasAccess} />
            </div>
          </>
        ) : (
          <div className="sm:col-span-2">
            <label className={labelClass}>{t('journalBulkLabel')}</label>
            <textarea aria-label={t('journalBulkLabel')} rows={7} className={`${inputClass} font-mono`} value={bulk} onChange={e => setBulk(e.target.value)} placeholder={t('journalBulkPlaceholder')} disabled={!hasAccess} />
            <p className="mt-1 text-[11px] text-cdc-muted">{t('journalBulkHint', { count: students.length })}</p>
          </div>
        )}
      </div>
      <GenerateButton busy={gen.busy} disabled={!hasAccess || students.length === 0} onClick={generate} icon={MessageSquareText} label={t('journalGenerate')} busyLabel={t('toolsGenerating')} />
      <ErrorLine error={gen.error} />

      {comments ? (
        <div className="mt-6 space-y-3" data-testid="journal-results">
          {comments.length > 1 && <div className="flex justify-end"><CopyButton text={allText} label={t('journalCopyAll')} done={t('exportCopied')} /></div>}
          {comments.map((c, i) => (
            <div key={i} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-sm font-black text-cdc-ink">{c.name}</span>
                <CopyButton text={c.comment} label={t('exportCopy')} done={t('exportCopied')} />
              </div>
              <textarea rows={3} maxLength={JOURNAL_COMMENT_MAX} className={inputClass} value={c.comment}
                onChange={e => { setComments(comments.map((x, j) => (j === i ? { ...x, comment: e.target.value } : x))); setDirty(true); }} />
              <p className={`mt-1 text-right text-[11px] font-bold ${c.comment.length >= JOURNAL_COMMENT_MAX ? 'text-amber-700' : 'text-cdc-muted'}`}>{c.comment.length} / {JOURNAL_COMMENT_MAX}</p>
            </div>
          ))}
          <SavedBar t={t} materialId={materialId} dirty={dirty} getPatch={() => ({ body: comments.map(c => `**${c.name}**: ${c.comment}`).join('\n\n'), content: { output: { comments } } })} onSaved={() => setDirty(false)} onOpenMaterials={onOpenMaterials} />
        </div>
      ) : <p className="mt-6 text-sm text-slate-400 dark:text-slate-500 italic">{t('journalEmpty')}</p>}
    </ToolCard>
  );
}
