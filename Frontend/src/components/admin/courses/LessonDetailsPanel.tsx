/**
 * The expandable "details" part of one lesson row in the curriculum editor: the length students see in the player (minutes;
 * a rendered AI video overwrites it with its real length - Backend services/learning/lessonDuration.ts), English title and
 * assignment prompt, resources, the assignment prompt and the AI conspectus (ka/en/ru), and for a lesson built from knowledge sources its
 * cited draft (ragSources/LessonRagDraft.tsx). Opened from the row's ⋯ menu (LessonMoreMenu.tsx);
 * the row itself, its upload/AI/subtitle actions and delete live in LessonRow.tsx.
 */
import { useState, useEffect } from 'react';
import RichTextEditor from '../../shared/RichTextEditor';
import { AdminLesson } from '../../../types/lms';
import { updateLesson } from '../../../services/courseService';
import { LessonGeneratedContent } from './LessonGeneratedContent';
import { LessonRagDraft } from './ragSources';
import { at } from '../../../i18n/admin';
import { MAX_LESSON_MINUTES, minutesOf, secondsFromMinutes } from './lessonDurationInput';

export function LessonDetailsPanel({ lesson, onChanged, hidden, togglingPreview, handleTogglePreview, regeneratingSubtitles, handleRegenerateSubtitles }: {
  lesson: AdminLesson;
  onChanged: () => void;
  /** Hidden rather than unmounted, so unsaved edits stay when the panel is closed and opened again. */
  hidden: boolean;
  togglingPreview: boolean;
  handleTogglePreview: () => void;
  regeneratingSubtitles: boolean;
  handleRegenerateSubtitles: () => void;
}) {
  const [newResourceUrl, setNewResourceUrl] = useState('');
  const [savingResources, setSavingResources] = useState(false);
  const [assignmentPrompt, setAssignmentPrompt] = useState(lesson.assignmentPrompt ?? '');
  const [savingPrompt, setSavingPrompt] = useState(false);
  const [titleEn, setTitleEn] = useState(lesson.titleEn ?? '');
  const [assignmentPromptEn, setAssignmentPromptEn] = useState(lesson.assignmentPromptEn ?? '');
  const [savingTranslations, setSavingTranslations] = useState(false);
  const [conspectusLang, setConspectusLang] = useState<'Ka' | 'En' | 'Ru'>('Ka');
  const [conspectusKa, setConspectusKa] = useState(lesson.conspectusKa ?? '');
  const [conspectusEn, setConspectusEn] = useState(lesson.conspectusEn ?? '');
  const [conspectusRu, setConspectusRu] = useState(lesson.conspectusRu ?? '');
  const [savingConspectus, setSavingConspectus] = useState(false);
  const [minutes, setMinutes] = useState(minutesOf(lesson.durationSeconds));
  const [savingDuration, setSavingDuration] = useState(false);
  const [durationError, setDurationError] = useState('');

  // A video render or the course agent's recompute may change the length while this row stays mounted: follow the refetch.
  useEffect(() => {
    setMinutes(minutesOf(lesson.durationSeconds));
  }, [lesson.durationSeconds]);

  // Unlike the other local-only form fields above, these two need to pick up
  // values written by SectionCard's "Translate" action (a sibling/parent
  // action, not this row's own save) once the curriculum refetches — a
  // plain useState initializer would go stale after that refetch since this
  // row never remounts (same lesson.id key).
  useEffect(() => {
    setTitleEn(lesson.titleEn ?? '');
    setAssignmentPromptEn(lesson.assignmentPromptEn ?? '');
  }, [lesson.titleEn, lesson.assignmentPromptEn]);

  // Same staleness reasoning as the useEffect above — a "🔁 Regenerate"
  // click re-runs the AI pipeline asynchronously and this row never
  // remounts, so the freshly-generated text has to be picked up from the
  // next curriculum refetch rather than a plain useState initializer.
  useEffect(() => {
    setConspectusKa(lesson.conspectusKa ?? '');
    setConspectusEn(lesson.conspectusEn ?? '');
    setConspectusRu(lesson.conspectusRu ?? '');
  }, [lesson.conspectusKa, lesson.conspectusEn, lesson.conspectusRu]);


  const handleAddResource = async () => {
    if (!newResourceUrl.trim()) return;
    setSavingResources(true);
    try {
      await updateLesson(lesson.id, { resources: [...lesson.resources, newResourceUrl.trim()] });
      setNewResourceUrl('');
      onChanged();
    } catch {
      alert(at("Unable to add resource — make sure it is a valid URL."));
    } finally {
      setSavingResources(false);
    }
  };

  const handleRemoveResource = async (url: string) => {
    setSavingResources(true);
    try {
      await updateLesson(lesson.id, { resources: lesson.resources.filter((r) => r !== url) });
      onChanged();
    } finally {
      setSavingResources(false);
    }
  };

  const handleSavePrompt = async () => {
    setSavingPrompt(true);
    try {
      await updateLesson(lesson.id, { assignmentPrompt: assignmentPrompt.trim() || null });
      onChanged();
    } catch {
      alert(at("Unable to save the assignment prompt."));
    } finally {
      setSavingPrompt(false);
    }
  };

  const handleSaveTranslations = async () => {
    setSavingTranslations(true);
    try {
      await updateLesson(lesson.id, {
        titleEn: titleEn.trim() || null,
        assignmentPromptEn: assignmentPromptEn.trim() || null,
      });
      onChanged();
    } catch {
      alert(at("Unable to save the English translation."));
    } finally {
      setSavingTranslations(false);
    }
  };


  // Saves all three languages together — simpler than a per-language save
  // button, and an admin polishing the AI draft is realistically editing
  // more than one language's text in the same sitting anyway.
  const handleSaveConspectus = async () => {
    setSavingConspectus(true);
    try {
      await updateLesson(lesson.id, {
        conspectusKa: conspectusKa.trim() || null,
        conspectusEn: conspectusEn.trim() || null,
        conspectusRu: conspectusRu.trim() || null,
      });
      onChanged();
    } catch {
      alert(at("Unable to save the conspectus."));
    } finally {
      setSavingConspectus(false);
    }
  };

  const handleSaveDuration = async () => {
    const seconds = secondsFromMinutes(minutes);
    if (seconds === null) {
      setDurationError(at("Enter whole minutes from 1 to 300."));
      return;
    }
    setDurationError('');
    setSavingDuration(true);
    try {
      await updateLesson(lesson.id, { durationSeconds: seconds });
      onChanged();
    } catch {
      alert(at("Unable to save the duration."));
    } finally {
      setSavingDuration(false);
    }
  };

  const CONSPECTUS_VALUE: Record<'Ka' | 'En' | 'Ru', string> = { Ka: conspectusKa, En: conspectusEn, Ru: conspectusRu };
  const CONSPECTUS_SETTER: Record<'Ka' | 'En' | 'Ru', (v: string) => void> = { Ka: setConspectusKa, En: setConspectusEn, Ru: setConspectusRu };

  return (
    <div hidden={hidden} className="px-4 pb-3 space-y-3 bg-gray-50/60 dark:bg-slate-900/40">
      <label className="flex items-center gap-2 text-xs font-medium text-gray-700 dark:text-slate-300 pt-2">
        <input type="checkbox" checked={lesson.isFreePreview} disabled={togglingPreview} onChange={handleTogglePreview} className="w-3.5 h-3.5" />
        {at("Free preview (watchable without purchasing, on the course landing page)")}
      </label>

      <div>
        <p className="text-xs font-medium text-gray-700 mb-1">{at("Duration (minutes)")}</p>
        <div className="flex items-center gap-2">
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_LESSON_MINUTES}
            step={1}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            aria-label={at("Duration (minutes)")}
            data-testid="lesson-duration-minutes"
            className="w-24 text-xs rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <button type="button" onClick={handleSaveDuration} disabled={savingDuration || minutes === minutesOf(lesson.durationSeconds)} className="text-xs font-medium text-white bg-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-60 shrink-0">
            {savingDuration ? at("Saving…") : at("Save")}
          </button>
        </div>
        {durationError && <p className="mt-1 text-xs text-red-600">{durationError}</p>}
        <p className="mt-1 text-[11px] text-gray-500">{at("Shown to students in the course player. A rendered AI video replaces it with its real length.")}</p>
      </div>

      <LessonRagDraft lessonId={lesson.id} draft={lesson.generatedContent?.ragDraft} />
      <LessonGeneratedContent content={lesson.generatedContent} />

      <div>
        <p className="text-xs font-medium text-gray-700 mb-1">{at("Title (English) — optional")}</p>
        <input
          value={titleEn}
          onChange={(e) => setTitleEn(e.target.value)}
          placeholder={at("Filled in by the section's Translate action, or type your own")}
          className="w-full text-xs rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500 mb-2"
        />
        <p className="text-xs font-medium text-gray-700 mb-1">{at("Assignment prompt (English) — optional")}</p>
        <div className="flex items-start gap-2">
          <textarea
            rows={2}
            value={assignmentPromptEn}
            onChange={(e) => setAssignmentPromptEn(e.target.value)}
            className="flex-1 text-xs rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <button type="button" onClick={handleSaveTranslations} disabled={savingTranslations} className="text-xs font-medium text-white bg-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-60 shrink-0">
            {savingTranslations ? at("Saving…") : at("Save")}
          </button>
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-700 mb-1">{at("Resources")}</p>
        <div className="space-y-1 mb-1.5">
          {lesson.resources.map((url) => (
            <div key={url} className="flex items-center gap-2">
              <span className="flex-1 text-xs text-gray-600 dark:text-slate-400 truncate">{url}</span>
              <button type="button" onClick={() => handleRemoveResource(url)} disabled={savingResources} className="text-xs text-red-500 hover:text-red-700">
                {at("Remove")}
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            value={newResourceUrl}
            onChange={(e) => setNewResourceUrl(e.target.value)}
            placeholder="https://... (PDF, ZIP, image, external link)"
            className="flex-1 text-xs rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <button type="button" onClick={handleAddResource} disabled={savingResources} className="text-xs font-medium text-white bg-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-60">
            {at("Add")}
          </button>
        </div>
      </div>

      <div>
        <p className="text-xs font-medium text-gray-700 mb-1">{at("Assignment prompt (optional)")}</p>
        <div className="flex items-start gap-2">
          <textarea
            rows={2}
            value={assignmentPrompt}
            onChange={(e) => setAssignmentPrompt(e.target.value)}
            placeholder={at("e.g. Upload your Figma link or design export")}
            className="flex-1 text-xs rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <button type="button" onClick={handleSavePrompt} disabled={savingPrompt} className="text-xs font-medium text-white bg-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-60 shrink-0">
            {savingPrompt ? at("Saving…") : at("Save")}
          </button>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <p className="text-xs font-medium text-gray-700">
            {at("Conspectus (AI study notes)")}{" "}{lesson.conspectusStatus === 'FAILED' && lesson.conspectusError && (
              <span className="text-red-500 font-normal">— {lesson.conspectusError}</span>
            )}
          </p>
          {lesson.bunnyVideoId && (
            <button
              type="button"
              onClick={handleRegenerateSubtitles}
              disabled={regeneratingSubtitles || lesson.subtitlesStatus === 'PROCESSING'}
              title={at("Re-runs the same AI pass that also regenerates captions")}
              className="shrink-0 text-[11px] font-medium text-purple-700 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 px-2 py-1 rounded disabled:opacity-50"
            >
              {regeneratingSubtitles ? at("Regenerating…") : at("✨ Regenerate")}
            </button>
          )}
        </div>
        <div className="flex gap-1 mb-1.5">
          {(['Ka', 'En', 'Ru'] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setConspectusLang(l)}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded ${
                conspectusLang === l ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-slate-400'
              }`}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <RichTextEditor
          rows={4}
          value={CONSPECTUS_VALUE[conspectusLang]}
          onChange={CONSPECTUS_SETTER[conspectusLang]}
          placeholder={at("Generated automatically once a video is uploaded — or write/edit it by hand here.")}
          className="text-xs"
        />
        <button
          type="button"
          onClick={handleSaveConspectus}
          disabled={savingConspectus}
          className="mt-1.5 text-xs font-medium text-white bg-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-60"
        >
          {savingConspectus ? at("Saving…") : at("Save conspectus")}
        </button>
      </div>
    </div>
  );
}
