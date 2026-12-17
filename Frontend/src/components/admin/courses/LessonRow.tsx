/**
 * One lesson row in the curriculum editor. The row itself stays small: title + one status badge
 * (LessonStatusBadge.tsx), the primary "Video & voice" dropdown (LessonVideoMenu.tsx: AI video lesson, formats
 * generation, re-voice, upload/replace) and the "⋯" settings popover (LessonMoreMenu.tsx: formats, Bunny ID, free
 * preview, subtitles, details, delete). The handlers that call the API live here; the details form is LessonDetailsPanel.tsx.
 */
import { useState, useRef, ChangeEvent } from 'react';
import { AdminLesson } from '../../../types/lms';
import { updateLesson, deleteLesson, uploadLessonVideo, regenerateLessonSubtitles } from '../../../services/courseService';
import { useCourseGeneration } from './courseGeneration';
import { autoSelection } from './lessonSelection';
import { useAiVideoLesson } from './useAiVideoLesson';
import { LessonStatusBadge } from './LessonStatusBadge';
import { LessonVideoMenu } from './LessonVideoMenu';
import { LessonMoreMenu } from './LessonMoreMenu';
import { LessonDetailsPanel } from './LessonDetailsPanel';

import { at, atf } from '../../../i18n/admin';
export function LessonRow({ lesson, onChanged }: { lesson: AdminLesson; onChanged: () => void }) {
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualVideoId, setManualVideoId] = useState('');
  const [savingManual, setSavingManual] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [togglingPreview, setTogglingPreview] = useState(false);
  const [regeneratingSubtitles, setRegeneratingSubtitles] = useState(false);
  const generation = useCourseGeneration();
  const ai = useAiVideoLesson(lesson, onChanged);
  // One language per row for both the AI video lesson (9 languages) and the format generation (KA/EN only).
  // It follows the toolbar's KA/EN selector until this row picks its own.
  const [ownLanguage, setOwnLanguage] = useState<string | null>(null);
  const language = ownLanguage ?? generation.language;
  const override = generation.overrides[lesson.id];
  const selection = override ?? autoSelection(lesson);

  const handleGenerate = async () => {
    if (language !== 'ka' && language !== 'en') return;
    if (selection.formats.includes('video') && lesson.videos?.[language] && !window.confirm(at("This lesson already has a video in this language. Replace it with an AI video?"))) return;
    await generation.generateLesson(lesson.id, language, selection);
  };
  const fileInputRef = useRef<HTMLInputElement>(null);
  const handleTogglePreview = async () => {
    setTogglingPreview(true);
    try {
      await updateLesson(lesson.id, { isFreePreview: !lesson.isFreePreview });
      onChanged();
    } catch {
      alert(at("Unable to update free-preview status."));
    } finally {
      setTogglingPreview(false);
    }
  };

  const handleRegenerateSubtitles = async () => {
    setRegeneratingSubtitles(true);
    try {
      await regenerateLessonSubtitles(lesson.id);
      onChanged();
    } catch (err: any) {
      alert(err?.response?.data?.message || at("Unable to start subtitle regeneration."));
    } finally {
      setRegeneratingSubtitles(false);
    }
  };

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadPct(0);
    try {
      await uploadLessonVideo(lesson.id, file, setUploadPct);
      onChanged();
    } catch (err: any) {
      const serverMessage = err?.response?.data?.message;
      alert(
        serverMessage
          ? atf("Direct upload failed: {0}\n\nYou can paste a Bunny Stream Video ID or embed URL instead using \"Set Bunny Video ID\" below.", serverMessage)
          : at("Direct upload failed — you can paste a Bunny Stream Video ID or embed URL instead using \"Set Bunny Video ID\" below.")
      );
      setShowManualInput(true);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSaveManualId = async () => {
    if (!manualVideoId.trim()) return;
    setSavingManual(true);
    try {
      await updateLesson(lesson.id, { bunnyVideoId: manualVideoId.trim() });
      setManualVideoId('');
      setShowManualInput(false);
      onChanged();
    } catch {
      alert(at("Unable to save that Bunny Video ID."));
    } finally {
      setSavingManual(false);
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(at("Delete this lesson?"))) return;
    await deleteLesson(lesson.id);
    onChanged();
  };

  return (
    <div className="border-t border-gray-100 dark:border-slate-800">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 text-sm">
        <div className="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 max-w-full truncate font-medium text-gray-800 dark:text-slate-200" title={lesson.title}>{lesson.title}</span>
          <LessonStatusBadge lesson={lesson} ai={ai} uploading={uploading} uploadPct={uploadPct} />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <LessonVideoMenu
            lesson={lesson}
            language={language}
            onLanguage={setOwnLanguage}
            ai={ai}
            formatsCount={selection.formats.length}
            generationBusy={generation.busy}
            onGenerateFormats={handleGenerate}
            uploading={uploading}
            uploadPct={uploadPct}
            onPickFile={() => fileInputRef.current?.click()}
          />
          <LessonMoreMenu
            lesson={lesson}
            selection={selection}
            auto={!override}
            onSelection={(next) => generation.setOverride(lesson.id, next)}
            onResetSelection={() => generation.setOverride(lesson.id, null)}
            onBunnyId={() => setShowManualInput((v) => !v)}
            togglingPreview={togglingPreview}
            onTogglePreview={handleTogglePreview}
            regeneratingSubtitles={regeneratingSubtitles}
            onRegenerateSubtitles={handleRegenerateSubtitles}
            detailsOpen={showMore}
            onDetails={() => setShowMore((v) => !v)}
            onDelete={handleDelete}
          />
        </div>
        {/* Kept outside the popover so it stays mounted while the browser's file picker is open. */}
        <input ref={fileInputRef} type="file" accept="video/*" onChange={handleFile} disabled={uploading} className="hidden" aria-hidden tabIndex={-1} />
      </div>
      <LessonDetailsPanel
        lesson={lesson}
        onChanged={onChanged}
        hidden={!showMore}
        togglingPreview={togglingPreview}
        handleTogglePreview={handleTogglePreview}
        regeneratingSubtitles={regeneratingSubtitles}
        handleRegenerateSubtitles={handleRegenerateSubtitles}
      />
      {showManualInput && (
        <div className="flex items-center gap-2 px-4 pb-3">
          <input
            autoFocus
            aria-label={at("Set Bunny Video ID")}
            value={manualVideoId}
            onChange={(e) => setManualVideoId(e.target.value)}
            placeholder={at("Enter Bunny Stream Video ID or Embed URL…")}
            className="flex-1 text-xs rounded-lg border border-gray-300 dark:border-slate-700 dark:bg-slate-900/60 dark:text-white px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-cyan-500"
          />
          <button
            type="button"
            onClick={handleSaveManualId}
            disabled={savingManual}
            className="text-xs font-medium text-white bg-indigo-600 px-3 py-1.5 rounded-lg hover:bg-indigo-700 disabled:opacity-60"
          >
            {savingManual ? at("Saving…") : at("Save")}
          </button>
        </div>
      )}
    </div>
  );
}


