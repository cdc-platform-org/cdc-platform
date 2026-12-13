/**
 * Course-wide AI generation bar of the curriculum editor: shared KA/EN selector, "generate all" and the
 * running job's progress and failures. State lives in courseGeneration.tsx.
 */
import VoiceEngineBadge from '../videoTutorials/VoiceEngineBadge';
import { at, atf } from '../../../i18n/admin';
import { useCourseGeneration, type GenerationLanguage } from './courseGeneration';

export function GenerationToolbar() {
  const { language, setLanguage, status, busy, generateBatch } = useCourseGeneration();

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3 dark:border-sky-900 dark:bg-sky-950/20">
      <div className="flex flex-wrap items-center gap-2">
        <VoiceEngineBadge />
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value as GenerationLanguage)}
          aria-label={at('Generation language')}
          className="rounded border border-sky-200 bg-white px-2 py-1 text-xs font-medium text-gray-800 dark:border-sky-800 dark:bg-slate-800 dark:text-slate-200"
        >
          <option value="ka">KA</option>
          <option value="en">EN</option>
        </select>
        <button
          type="button"
          onClick={() => generateBatch()}
          disabled={busy}
          className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
        >
          {at('✨ Generate whole course')}
        </button>
        <span className="text-xs text-gray-500 dark:text-slate-400">{at('Uses each lesson\'s formats and skips what already exists.')}</span>
      </div>
      {status && (
        <p role="status" className="mt-2 text-xs font-medium text-gray-700 dark:text-slate-300">
          {status.running ? atf('Generating… {0} of {1} lessons done.', status.done, status.total) : atf('Finished: {0} of {1} lessons.', status.done, status.total)}
        </p>
      )}
      {status && status.failed.length > 0 && (
        <ul className="mt-1 max-h-32 overflow-y-auto text-xs text-red-600">
          {status.failed.map((f, i) => (
            <li key={i}>{f.title} ({f.format}): {f.error}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
