/**
 * The curriculum editor's one course-wide AI toolbar. It joins the course-wide jobs:
 *  - "Knowledge / RAG sources": pick verified knowledge, preview a grounded syllabus, build sections + lessons from it
 *    (ragSources/; the panel opens under the controls and keeps its selection while closed);
 *  - "Generate whole course" in KA/EN (state in courseGeneration.tsx; each lesson's formats come from its ⋯ menu);
 *  - "Re-voice video lessons" in a chosen Gemini TTS voice (state in useCourseRevoice.ts; server caps each batch,
 *    so the button is pressed again while videos remain).
 * Below the controls, one compact status area shows progress, warnings and failures of the last two.
 */
import { useState } from 'react';
import VoiceEngineBadge from '../videoTutorials/VoiceEngineBadge';
import { at, atf } from '../../../i18n/admin';
import { NARRATION_VOICES } from '../../videoTutorials/narrationVoices';
import { useCourseGeneration, type GenerationLanguage } from './courseGeneration';
import { useCourseRevoice } from './useCourseRevoice';
import { RagSourcesPanel, useRagCourseGeneration } from './ragSources';

const selectClass = 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';
const labelClass = 'text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400';

export function CourseGenerationToolbar({ courseId, onFinished }: { courseId: string; onFinished: () => void }) {
  const { language, setLanguage, status, busy, generateBatch } = useCourseGeneration();
  const revoice = useCourseRevoice(courseId, onFinished);
  const rag = useRagCourseGeneration(courseId, language, onFinished);
  // Mounted on first open, then only hidden: the picked sources and the preview survive closing the panel.
  const [ragOpen, setRagOpen] = useState(false);
  const [ragMounted, setRagMounted] = useState(false);
  const toggleRag = () => {
    setRagOpen((open) => !open);
    setRagMounted(true);
  };
  const failed = status?.failed ?? [];
  const noVideos = revoice.loaded && revoice.total === 0;

  return (
    <section aria-label={at('AI generation')} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>{at('Language')}</span>
            <select value={language} onChange={(e) => setLanguage(e.target.value as GenerationLanguage)} aria-label={at('Generation language')} className={selectClass}>
              <option value="ka">KA</option>
              <option value="en">EN</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => generateBatch()}
            disabled={busy}
            title={at("Uses each lesson's formats and skips what already exists.")}
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 disabled:opacity-50"
          >
            {at('✨ Generate whole course')}
          </button>
          <button
            type="button"
            onClick={toggleRag}
            aria-expanded={ragOpen}
            aria-controls="rag-sources-panel"
            title={at('Generate the syllabus and lessons from verified knowledge-base folders, documents and glossary sets.')}
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            {at('📚 Knowledge / RAG sources')}{rag.selectedCount > 0 ? ` (${rag.selectedCount})` : ''} {ragOpen ? '▴' : '▾'}
          </button>
        </div>

        <span aria-hidden className="hidden h-8 w-px bg-slate-200 sm:block dark:bg-slate-700" />

        <div className="flex flex-wrap items-end gap-2" data-testid="revoice-panel">
          <label className="flex flex-col gap-1">
            <span className={labelClass}>{at('Voice')}</span>
            <select value={revoice.voice} onChange={(e) => revoice.setVoice(e.target.value)} disabled={revoice.busy || revoice.running > 0 || noVideos} aria-label={at('Narrator voice')} className={selectClass}>
              {NARRATION_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <button
            type="button"
            onClick={revoice.start}
            disabled={revoice.busy || revoice.running > 0 || revoice.todo === 0}
            title={noVideos ? at('This course has no AI video lessons yet.') : atf('{0} of {1} videos are in this voice.', revoice.inVoice, revoice.total)}
            className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-violet-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:opacity-50"
          >
            {at('🎙 Re-voice video lessons')}{revoice.todo > 0 ? ` (${revoice.todo})` : ''}
          </button>
        </div>

        <VoiceEngineBadge className="sm:ml-auto" />
      </div>

      {ragMounted && (
        <div id="rag-sources-panel" hidden={!ragOpen}>
          <RagSourcesPanel rag={rag} languageLabel={language.toUpperCase()} otherJobBusy={busy} />
        </div>
      )}

      {/* One status area for both jobs; polite so screen readers hear progress without being interrupted. */}
      <div role="status" aria-live="polite" className="mt-2 space-y-1 text-xs empty:hidden">
        {status && (
          <p className="font-medium text-slate-700 dark:text-slate-300">
            {status.running ? atf('Generating… {0} of {1} lessons done.', status.done, status.total) : atf('Finished: {0} of {1} lessons.', status.done, status.total)}
          </p>
        )}
        {revoice.total > 0 && (
          <p className="text-slate-600 dark:text-slate-400">
            {atf('{0} of {1} videos are in this voice.', revoice.inVoice, revoice.total)}
            {revoice.noPlan > 0 && <span className="text-amber-700 dark:text-amber-400"> · {atf('{0} old video(s) without a saved plan will be written again (15-20 minutes).', revoice.noPlan)}</span>}
          </p>
        )}
        {noVideos && <p className="text-slate-500 dark:text-slate-400">{at('This course has no AI video lessons yet.')}</p>}
        {revoice.jobs.length > 0 && (
          <p className="text-violet-700 dark:text-violet-300">
            {at('Re-voicing:')} {revoice.jobs.map((j) => `${j.title} (${j.language}, ${j.voice})${j.total ? ` ${j.done}/${j.total}` : '…'}`).join(' · ')}
          </p>
        )}
        {revoice.message && <p className="font-medium text-slate-700 dark:text-slate-300">{revoice.message}</p>}
      </div>
      {failed.length > 0 && (
        <details className="mt-1 text-xs text-red-600 dark:text-red-400">
          <summary className="cursor-pointer font-semibold">{atf('{0} lesson(s) failed — show details', failed.length)}</summary>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto pl-4">
            {failed.map((f, i) => <li key={i}>{f.title} ({f.format}): {at(f.error)}</li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
