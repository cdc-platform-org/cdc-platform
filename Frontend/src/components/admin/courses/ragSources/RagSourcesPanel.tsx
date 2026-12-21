/**
 * "Knowledge / RAG sources" panel of the curriculum editor's AI toolbar (CourseGenerationToolbar.tsx): pick verified folders,
 * documents and glossary sets (or auto-match them from the course title and description), see the source count and the
 * locale / coverage warnings, then the 2-step flow:
 *   1. "Generate Syllabus (Preview)"  - sections, lesson outlines, glossary and quick checks grounded in the sources, with citations;
 *   2. "Build Full Course"            - appends exactly that preview as sections and lessons (existing ones are never touched).
 * The manual "+ Add section" of CurriculumEditor.tsx stays as it is. State: useRagCourseGeneration.ts.
 */
import { useEffect } from 'react';
import { at, atf } from '../../../../i18n/admin';
import { RagSourcePicker } from './RagSourcePicker';
import { RagSyllabusPreview } from './RagSyllabusPreview';
import { ragWarningText } from './ragCopy';
import { RAG_LESSONS, type RagCourseGeneration } from './useRagCourseGeneration';

const inputClass = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';
const labelClass = 'text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400';
const toneClass = { info: 'text-slate-700 dark:text-slate-300', error: 'text-red-600 dark:text-red-400', success: 'text-emerald-700 dark:text-emerald-300' } as const;

export function RagSourcesPanel({ rag, languageLabel, otherJobBusy }: { rag: RagCourseGeneration; languageLabel: string; otherJobBusy: boolean }) {
  const { sources, check, preview, busy, ensureLoaded } = rag;
  // Mounted on the first open (and again after the editor switches course, which empties the picker).
  useEffect(() => { ensureLoaded(); }, [ensureLoaded]);
  const glossaryPicked = sources ? sources.documents.filter((d) => d.kind === 'glossary' && rag.docKeys.includes(d.key)).length : 0;
  const warnings = preview?.warnings ?? check?.warnings ?? [];
  const canPreview = rag.selectedCount > 0 && !busy && !otherJobBusy;
  const canBuild = Boolean(preview) && !rag.previewStale && !busy && !otherJobBusy;

  return (
    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3 dark:border-slate-700" data-testid="rag-sources-panel">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          {atf('{0} selected', rag.selectedCount)}
          <span className="ml-1 font-normal text-slate-500 dark:text-slate-400">
            ({atf('{0} folder(s), {1} document(s), {2} glossary set(s)', rag.folderIds.length, rag.docKeys.length - glossaryPicked, glossaryPicked)})
          </span>
        </p>
        <button
          type="button"
          onClick={rag.autoMatch}
          disabled={Boolean(busy) || !sources}
          title={at('Finds verified sources about this course title and description (search only, no AI cost).')}
          className="rounded-lg border border-indigo-300 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
        >
          {busy === 'auto' ? at('Matching…') : at('🔎 Auto-match from title/context')}
        </button>
        {rag.selectedCount > 0 && (
          <button type="button" onClick={rag.clearSelection} disabled={Boolean(busy)} className="text-xs text-slate-500 hover:text-slate-700 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200">
            {at('Clear selection')}
          </button>
        )}
      </div>

      {rag.loading && <p className="text-xs text-slate-500">{at('Loading knowledge sources…')}</p>}
      {!rag.loading && !sources && rag.message?.tone === 'error' && (
        <button type="button" onClick={ensureLoaded} className="text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300">{at('Load knowledge sources again')}</button>
      )}
      {sources && (
        <RagSourcePicker sources={sources} folderIds={rag.folderIds} docKeys={rag.docKeys} onToggleFolder={rag.toggleFolder} onToggleDoc={rag.toggleDoc} disabled={Boolean(busy)} />
      )}

      {check && (
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {atf('{0} document(s) · {1} passage(s) · {2} glossary set(s)', check.documents, check.matchedChunks, check.glossarySets)}
          {check.coverage !== null && <> · {atf('coverage of the course words: {0}%', Math.round(check.coverage * 100))}</>}
        </p>
      )}
      {warnings.length > 0 && (
        <ul className="space-y-0.5 text-xs text-amber-700 dark:text-amber-400" aria-label={at('Warnings')}>
          {warnings.map((w, i) => <li key={`${w.code}-${i}`}>⚠ {ragWarningText(w)}</li>)}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className={labelClass}>{at('Lessons')}</span>
          <input
            type="number"
            min={RAG_LESSONS.min}
            max={RAG_LESSONS.max}
            value={rag.lessonCount}
            onChange={(e) => rag.setLessonCount(Math.min(RAG_LESSONS.max, Math.max(RAG_LESSONS.min, Number(e.target.value) || RAG_LESSONS.default)))}
            className={`${inputClass} w-20`}
          />
        </label>
        <label className="flex min-w-[12rem] flex-1 flex-col gap-1">
          <span className={labelClass}>{at('Focus (optional)')}</span>
          <input value={rag.focus} maxLength={1000} onChange={(e) => rag.setFocus(e.target.value)} placeholder={at('e.g. for beginners, practical examples first')} className={inputClass} />
        </label>
      </div>

      <ol className="flex flex-wrap items-center gap-2" aria-label={at('Course generation steps')}>
        <li>
          <button
            type="button"
            onClick={rag.generatePreview}
            disabled={!canPreview}
            title={atf('Drafts the syllabus in {0} from the picked sources only. Nothing is saved yet.', languageLabel)}
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-50"
          >
            {busy === 'preview' ? at('Generating syllabus…') : at('① Generate Syllabus (Preview)')}
          </button>
        </li>
        <li aria-hidden className="text-slate-400">→</li>
        <li>
          <button
            type="button"
            onClick={rag.buildCourse}
            disabled={!canBuild}
            title={at('Adds the previewed sections and lessons after the existing ones, with source citations.')}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-50"
          >
            {busy === 'build' ? at('Building course…') : at('② Build Full Course')}
          </button>
        </li>
      </ol>
      {rag.selectedCount === 0 && !preview && <p className="text-[11px] text-slate-500 dark:text-slate-400">{at('Pick at least one folder, document or glossary set, or use auto-match.')}</p>}
      {rag.previewStale && <p className="text-[11px] text-amber-700 dark:text-amber-400">{at('The selection or options changed after the preview: generate the preview again before building.')}</p>}

      <div role="status" aria-live="polite" className="text-xs empty:hidden">
        {rag.message && <p className={`font-medium ${toneClass[rag.message.tone]}`}>{rag.message.text}</p>}
      </div>

      {preview && <RagSyllabusPreview syllabus={preview} />}
    </div>
  );
}
