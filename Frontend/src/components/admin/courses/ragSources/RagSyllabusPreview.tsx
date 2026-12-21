/**
 * Read-only preview of a syllabus generated from knowledge sources (step 1 of 2): sections, lessons with outline,
 * objectives, key terms and quick checks, each with its source citations [S1]; the course glossary and the cited passages.
 * Nothing here is saved: "Build Full Course" (RagSourcesPanel.tsx) writes exactly this preview.
 */
import { at, atf } from '../../../../i18n/admin';
import type { RagGroundingSource, RagSyllabus } from '../../../../services/courseRagService';

function Citations({ ids, byId }: { ids: string[]; byId: Map<string, RagGroundingSource> }) {
  if (ids.length === 0) return null;
  return (
    <span className="ml-1 inline-flex flex-wrap gap-0.5 align-middle">
      {ids.map((id) => {
        const s = byId.get(id);
        return (
          <span key={id} title={s ? `${s.title}\n${s.excerpt}` : id} className="cursor-help rounded bg-emerald-50 px-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
            {id}
          </span>
        );
      })}
    </span>
  );
}

export function RagSyllabusPreview({ syllabus }: { syllabus: RagSyllabus }) {
  const byId = new Map(syllabus.sources.map((s) => [s.id, s]));
  const lessons = syllabus.sections.reduce((n, s) => n + s.lessons.length, 0);

  return (
    <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/40 p-2 text-xs text-slate-800 dark:border-emerald-900 dark:bg-emerald-950/20 dark:text-slate-200" data-testid="rag-syllabus-preview">
      <p className="font-semibold">
        {atf('Preview: {0} section(s), {1} lesson(s), {2} glossary term(s) from {3} source passage(s).', syllabus.sections.length, lessons, syllabus.glossary.length, syllabus.sources.length)}
        <span className="ml-2 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
          {syllabus.mode === 'ai' ? at('AI draft') : at('Extractive outline')}
        </span>
        {syllabus.cached && <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">{at('(same input: earlier preview reused)')}</span>}
      </p>

      <ol className="space-y-1.5">
        {syllabus.sections.map((section, si) => (
          <li key={si}>
            <details open={si === 0} className="rounded border border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900/60">
              <summary className="cursor-pointer font-semibold">
                {si + 1}. {section.title} <span className="font-normal text-slate-500 dark:text-slate-400">({atf('{0} lesson(s)', section.lessons.length)})</span>
              </summary>
              {section.summary && <p className="mt-1 text-slate-600 dark:text-slate-400">{section.summary}</p>}
              <ol className="mt-1 space-y-1.5 pl-3">
                {section.lessons.map((lesson, li) => (
                  <li key={li} className="border-l-2 border-sky-200 pl-2 dark:border-sky-800">
                    <p className="font-medium">
                      {si + 1}.{li + 1} {lesson.title}
                      <Citations ids={lesson.sources} byId={byId} />
                    </p>
                    <ul className="list-disc pl-4 text-slate-700 dark:text-slate-300">{lesson.outline.map((o, i) => <li key={i}>{o}</li>)}</ul>
                    {lesson.objectives.length > 0 && (
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400"><span className="font-semibold">{at('Objectives:')}</span> {lesson.objectives.join(' · ')}</p>
                    )}
                    {lesson.keyTerms.length > 0 && (
                      <p className="mt-0.5"><span className="font-semibold">{at('Key terms:')}</span>{' '}
                        {lesson.keyTerms.map((t, i) => <span key={i} className="mr-2"><em>{t.term}</em> — {t.definition}<Citations ids={t.sources} byId={byId} /></span>)}
                      </p>
                    )}
                    {lesson.quickChecks.length > 0 && (
                      <ul className="mt-0.5 pl-4">
                        {lesson.quickChecks.map((q, i) => <li key={i}>✓ {q.question}<Citations ids={q.sources} byId={byId} /></li>)}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </details>
          </li>
        ))}
      </ol>

      {syllabus.glossary.length > 0 && (
        <details className="rounded border border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900/60">
          <summary className="cursor-pointer font-semibold">{atf('Glossary ({0})', syllabus.glossary.length)}</summary>
          <dl className="mt-1 space-y-0.5">
            {syllabus.glossary.map((t, i) => (
              <div key={i}><dt className="inline font-semibold">{t.term}</dt> — <dd className="inline">{t.definition}<Citations ids={t.sources} byId={byId} /></dd></div>
            ))}
          </dl>
        </details>
      )}

      <details className="rounded border border-slate-200 bg-white p-1.5 dark:border-slate-700 dark:bg-slate-900/60">
        <summary className="cursor-pointer font-semibold">{atf('Sources used ({0})', syllabus.sources.length)}</summary>
        <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto">
          {syllabus.sources.map((s) => (
            <li key={s.id}>
              <span className="font-semibold text-emerald-700 dark:text-emerald-300">{s.id}</span> {s.title}
              {s.kind === 'glossary' && <span className="ml-1 text-[10px] text-slate-500">({at('glossary')})</span>}
              <span className="block truncate text-slate-500 dark:text-slate-400" title={s.excerpt}>{s.excerpt}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
