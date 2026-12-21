/**
 * Admin view of a lesson built from knowledge sources: its outline, key terms and quick checks with the knowledge-library
 * passages they cite (Lesson.generatedContent.ragDraft, Backend services/courseRagGeneration/build.ts). Learners never get it;
 * the lesson's slides, quiz and assignments are shown separately (LessonGeneratedContent.tsx) - they are written only from these
 * documents, and `grounded` lists which ones each format cites (Backend courseRagGeneration/groundingPrompt.ts).
 * Opening it asks the server what became of each document since: a newer version waiting for a check is not the same as removed.
 */
import { useState } from 'react';
import { at, atf } from '../../../../i18n/admin';
import { getLessonSourceStatus, type RagSourceState } from '../../../../services/courseRagService';
import type { LessonRagDraftContent } from '../../../../types/lms';
import { sourceStateText } from './ragCopy';

// at() needs literal keys, so the names are looked up here rather than built from the format id.
const formatName = (format: string): string => {
  switch (format) {
    case 'slides': return at('Slides');
    case 'audioDrill': return at('Audio Drill');
    case 'quiz': return at('Quiz');
    default: return at('Assignments');
  }
};

const stateClass: Record<RagSourceState, string> = {
  live: '',
  pending_replacement: 'text-sky-700 dark:text-sky-300',
  replaced: 'text-amber-700 dark:text-amber-400',
  removed: 'text-red-600 dark:text-red-400',
};

export function LessonRagDraft({ lessonId, draft }: { lessonId: string; draft: LessonRagDraftContent | null | undefined }) {
  const [states, setStates] = useState<Record<string, RagSourceState> | null>(null);
  const [failed, setFailed] = useState(false);
  // Asked again on every opening: a document may be verified or removed while the editor stays open.
  const load = async () => {
    setFailed(false);
    try {
      const statuses = await getLessonSourceStatus(lessonId);
      setStates(Object.fromEntries(statuses.map((s) => [`${s.documentId ?? ''}|${s.sourceKey}`, s.state])));
    } catch {
      setStates(null);
      setFailed(true);
    }
  };
  if (!draft || !Array.isArray(draft.outline)) return null;
  const sources = draft.sources ?? [];
  const grounded = Object.entries(draft.grounded ?? {}).flatMap(([lang, formats]) =>
    Object.entries(formats ?? {}).map(([format, docs]) => ({ key: `${lang}-${format}`, label: `${formatName(format)} (${lang.toUpperCase()})`, titles: (docs ?? []).map((d) => d.title) })));
  const titleOf = (id: string) => sources.find((s) => s.id === id)?.title ?? id;
  const cite = (ids: string[]) => (ids.length ? <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"> [{ids.join(', ')}]</span> : null);

  return (
    <details onToggle={(e) => { if (e.currentTarget.open) void load(); }} className="rounded-lg border border-emerald-200 bg-white p-2 text-xs text-gray-700 dark:border-emerald-900 dark:bg-slate-900/60 dark:text-slate-300">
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
          <ul className="pl-4">{sources.map((s) => {
            const state = states?.[`${s.documentId ?? ''}|${s.sourceKey}`];
            const note = sourceStateText(state);
            return (
              <li key={s.id}>
                <span className="font-semibold">{s.id}</span> {titleOf(s.id)}{s.kind === 'glossary' ? ` (${at('glossary')})` : ''}
                {state && note && <span className={`ml-1 font-medium ${stateClass[state]}`}>— {note}</span>}
              </li>
            );
          })}</ul>
          {failed && <p className="text-red-600 dark:text-red-400">{at('The current state of these documents could not be loaded.')}</p>}
        </div>
      )}
      <p className="mt-1 text-gray-500 dark:text-slate-400">{at('Slides, quiz, assignments and videos of this lesson are generated only from these documents.')}</p>
      {grounded.length > 0 && (
        <ul className="pl-4" aria-label={at('Documents cited by the generated material')}>
          {grounded.map((g) => <li key={g.key}><span className="font-semibold">{g.label}:</span> {g.titles.join(', ')}</li>)}
        </ul>
      )}
    </details>
  );
}
