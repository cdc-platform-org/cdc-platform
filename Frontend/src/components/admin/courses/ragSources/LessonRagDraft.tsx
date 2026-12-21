/**
 * Admin view of a lesson built from knowledge sources: its outline, key terms and quick checks with the knowledge-library
 * passages they cite (Lesson.generatedContent.ragDraft, Backend services/courseRagGeneration/build.ts). Learners never get it;
 * the lesson's slides, quiz and assignments are generated separately (LessonGeneratedContent.tsx).
 */
import { at, atf } from '../../../../i18n/admin';
import type { LessonRagDraftContent } from '../../../../types/lms';

export function LessonRagDraft({ draft }: { draft: LessonRagDraftContent | null | undefined }) {
  if (!draft || !Array.isArray(draft.outline)) return null;
  const sources = draft.sources ?? [];
  const titleOf = (id: string) => sources.find((s) => s.id === id)?.title ?? id;
  const cite = (ids: string[]) => (ids.length ? <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"> [{ids.join(', ')}]</span> : null);

  return (
    <details className="rounded-lg border border-emerald-200 bg-white p-2 text-xs text-gray-700 dark:border-emerald-900 dark:bg-slate-900/60 dark:text-slate-300">
      <summary className="cursor-pointer font-semibold">
        {at('📚 Knowledge-source draft')} <span className="font-normal text-gray-500 dark:text-slate-400">({draft.language.toUpperCase()}, {draft.mode === 'ai' ? at('AI draft') : at('Extractive outline')})</span>
      </summary>
      <ul className="mt-1 list-disc pl-4">{draft.outline.map((o, i) => <li key={i}>{o}</li>)}</ul>
      {draft.objectives.length > 0 && <p className="mt-1"><span className="font-semibold">{at('Objectives:')}</span> {draft.objectives.join(' · ')}</p>}
      {draft.keyTerms.length > 0 && (
        <p className="mt-1"><span className="font-semibold">{at('Key terms:')}</span>{' '}
          {draft.keyTerms.map((t, i) => <span key={i} className="mr-2"><em>{t.term}</em> — {t.definition}{cite(t.sources)}</span>)}
        </p>
      )}
      {draft.quickChecks.length > 0 && (
        <div className="mt-1">
          <p className="font-semibold">{at('Quick checks (no answer key; not graded):')}</p>
          <ul className="pl-4">{draft.quickChecks.map((q, i) => <li key={i}>{q.question}{cite(q.sources)}</li>)}</ul>
        </div>
      )}
      {sources.length > 0 && (
        <div className="mt-1">
          <p className="font-semibold">{atf('Sources ({0})', sources.length)}</p>
          <ul className="pl-4">{sources.map((s) => <li key={s.id}><span className="font-semibold">{s.id}</span> {titleOf(s.id)}{s.kind === 'glossary' ? ` (${at('glossary')})` : ''}</li>)}</ul>
        </div>
      )}
    </details>
  );
}
