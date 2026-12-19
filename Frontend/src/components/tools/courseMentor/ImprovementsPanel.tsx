/**
 * Personal Mentor — "improve the program from the results": the teacher runs the agent (Backend improvementAgent.ts), reads each
 * suggestion with its evidence and a Before / After of the lesson, and applies or dismisses it. The agent only drafts; the lesson
 * changes on the teacher's click. All texts are plain text here (never HTML).
 */
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Check, Loader2, Wand2, X } from 'lucide-react';
import { ImprovementProposal, apiErrorMessage, decideImprovement, listImprovements, runImprovementAnalysis } from '../../../services/courseMentorService';
import { MentorInline, MentorMarkdown } from './MentorMarkdown';

function Side({ label, data }: { label: string; data: Record<string, string[]> | undefined }) {
  const lines = Object.values(data ?? {}).flat();
  return (
    <div className="flex-1 min-w-[200px] rounded-lg bg-cdc-surface border border-cdc-border p-2">
      <p className="text-[11px] font-bold uppercase text-cdc-muted">{label}</p>
      {lines.length === 0 ? <p className="text-xs text-cdc-muted">—</p> : <ul className="mt-1 list-disc pl-4 space-y-0.5 text-xs text-cdc-ink">{lines.map((l, i) => <li key={i}><MentorInline text={l} /></li>)}</ul>}
    </div>
  );
}

export default function ImprovementsPanel({ courseId, onApplied }: { courseId: string; onApplied?: () => void }) {
  const { t } = useTranslation('courseMentor');
  const [items, setItems] = useState<ImprovementProposal[]>([]);
  const [busy, setBusy] = useState<string | null>(null); // 'run' or a proposal id
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setItems(await listImprovements(courseId)); } catch (err) { setError(apiErrorMessage(err, t('improvements.failed'))); }
  }, [courseId, t]);
  useEffect(() => { void load(); }, [load]);

  const fail = (err: unknown) => {
    const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code;
    setError(code === 'RUN_LIMIT' ? t('improvements.limit') : code === 'STALE' ? t('improvements.stale') : apiErrorMessage(err, t('improvements.failed')));
  };

  const run = async () => {
    setBusy('run'); setError(null); setNote(null);
    try {
      const out = await runImprovementAnalysis(courseId);
      setNote(out.weakLessons === 0 ? t('improvements.none') : t('improvements.created', { proposals: out.proposals, lessons: out.weakLessons }));
      await load();
    } catch (err) { fail(err); } finally { setBusy(null); }
  };

  const decide = async (id: string, decision: 'apply' | 'reject') => {
    setBusy(id); setError(null); setNote(null);
    try {
      await decideImprovement(courseId, id, decision);
      if (decision === 'apply') { setNote(t('improvements.applied')); onApplied?.(); }
    } catch (err) { fail(err); } finally { setBusy(null); await load(); }
  };

  return (
    <div className="rounded-xl border border-cdc-border bg-cdc-bg p-4 space-y-3" data-testid="improvements">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 font-extrabold text-cdc-ink"><Wand2 className="w-4 h-4 text-cdc-primary" aria-hidden />{t('improvements.title')}</h3>
        <button type="button" onClick={run} disabled={busy !== null}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-bold text-white bg-cdc-primary cursor-pointer disabled:opacity-60">
          {busy === 'run' && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}{busy === 'run' ? t('improvements.running') : t('improvements.run')}
        </button>
      </div>
      <p className="text-xs text-cdc-muted">{t('improvements.hint')}</p>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {note && <p role="status" className="text-sm font-semibold text-cdc-ink">{note}</p>}
      {items.length === 0 && !note && !error && <p className="text-sm text-cdc-muted">{t('improvements.empty')}</p>}
      <ul className="space-y-3">
        {items.map((p) => (
          <li key={p.id} className="rounded-xl border border-cdc-border bg-cdc-surface p-3 space-y-2">
            <p className="text-xs text-cdc-muted">{p.lessonPosition}. <MentorInline text={p.lessonTitle} /> · <MentorInline text={p.topic} /></p>
            <p className="font-bold text-cdc-ink">{t(`improvements.kind.${p.kind}`)}</p>
            <p className="text-xs text-cdc-muted">{t('improvements.evidence', { wrong: p.evidence.wrong, answers: p.evidence.answers, students: p.evidence.studentsAffected, chats: p.evidence.confusedChats })}</p>
            <MentorMarkdown text={p.rationale} className="text-cdc-ink" />
            {p.preview && (
              <div className="flex flex-wrap gap-2">
                <Side label={t('improvements.before')} data={p.preview.before} />
                <Side label={t('improvements.after')} data={p.preview.after} />
              </div>
            )}
            {p.stale && <p role="alert" className="text-xs font-semibold text-amber-600">{t('improvements.stale')}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={() => decide(p.id, 'apply')} disabled={busy !== null || p.stale}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white bg-emerald-600 cursor-pointer disabled:opacity-50"><Check className="w-3.5 h-3.5" aria-hidden />{t('improvements.apply')}</button>
              <button type="button" onClick={() => decide(p.id, 'reject')} disabled={busy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-cdc-ink bg-cdc-bg border border-cdc-border cursor-pointer disabled:opacity-50"><X className="w-3.5 h-3.5" aria-hidden />{t('improvements.reject')}</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
