/**
 * The primary "Video & voice" dropdown of one lesson row: the row's language, then create the AI video lesson,
 * generate the lesson's chosen formats, re-voice in Aoede, and upload or replace the video file.
 * The handlers and state live in LessonRow.tsx / useAiVideoLesson.ts; this file only lays them out.
 */
import { ChevronDown, Loader2 } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import type { AdminLesson } from '../../../types/lms';
import { MenuHeading, MenuItem, MenuPopover } from './MenuPopover';
import type { useAiVideoLesson } from './useAiVideoLesson';

// AI video lessons can be made in all 9 site languages; the multi-format generation only in KA/EN.
export const LESSON_LANGUAGES: [string, string][] = [['ka', 'ქართული'], ['en', 'English'], ['de', 'Deutsch'], ['es', 'Español'], ['fr', 'Français'], ['uk', 'Українська'], ['tr', 'Türkçe'], ['hy', 'Հայերեն'], ['az', 'Azərbaycanca']];

export function LessonVideoMenu({ lesson, language, onLanguage, ai, formatsCount, generationBusy, onGenerateFormats, uploading, uploadPct, onPickFile }: {
  lesson: AdminLesson;
  language: string;
  onLanguage: (language: string) => void;
  ai: ReturnType<typeof useAiVideoLesson>;
  formatsCount: number;
  generationBusy: boolean;
  onGenerateFormats: () => void;
  uploading: boolean;
  uploadPct: number;
  onPickFile: () => void;
}) {
  const formatsLanguage = language === 'ka' || language === 'en';
  const hasAiVideo = ai.existing.includes(language);
  const busy = ai.running || uploading;

  return (
    <MenuPopover
      label={at('Video & voice')}
      testId="ai-video-lesson"
      triggerClassName="inline-flex items-center gap-1.5 rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-1.5 text-xs font-semibold text-violet-700 hover:bg-violet-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-violet-800 dark:bg-violet-900/30 dark:text-violet-200 dark:hover:bg-violet-900/50"
      trigger={
        <>
          {busy && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
          <span>{at('Video & voice')}</span>
          <ChevronDown className="h-3 w-3" aria-hidden />
        </>
      }
    >
      {(close) => (
        <div className="space-y-0.5">
          <label className="flex items-center justify-between gap-2 px-2.5 py-1">
            <span className="font-medium text-slate-600 dark:text-slate-300">{at('Language')}</span>
            <select
              value={language}
              onChange={(e) => onLanguage(e.target.value)}
              disabled={ai.running}
              aria-label={at('Lesson video language')}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-violet-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {LESSON_LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}{ai.existing.includes(code) ? ' ✓' : ''}</option>)}
            </select>
          </label>

          <MenuHeading>{at('AI')}</MenuHeading>
          <MenuItem
            onClick={() => { void ai.start(language); close(); }}
            disabled={ai.running}
            hint={at('AI drafts slides, voice-over and AIA quiz checkpoints from the lesson text')}
          >
            {ai.running ? `${at('Creating')}${ai.job && ai.job.total ? ` ${ai.job.done}/${ai.job.total}` : '…'}` : at('🎬 Generate AI Video Lesson')}
          </MenuItem>
          <MenuItem
            onClick={() => { void ai.revoice(language); close(); }}
            disabled={ai.running || !hasAiVideo}
            hint={hasAiVideo ? at('Voices this language\'s AI video again') : at('First create an AI video lesson in this language.')}
            testId="ai-video-revoice"
          >
            {at('🎙 Re-voice (Aoede)')}
          </MenuItem>
          <MenuItem
            onClick={() => { onGenerateFormats(); close(); }}
            disabled={generationBusy || !formatsLanguage}
            hint={formatsLanguage ? at('Generate the chosen formats from the lesson material') : at('Formats are generated in KA or EN only.')}
          >
            {generationBusy ? at('Generating...') : atf('✨ Generate {0} formats', formatsCount)}
          </MenuItem>

          <MenuHeading>{at('Video file')}</MenuHeading>
          <MenuItem onClick={() => { onPickFile(); close(); }} disabled={uploading} hint={at('Bunny Stream upload')}>
            {uploading ? atf('Uploading {0}%…', uploadPct) : lesson.bunnyVideoId ? at('Replace video') : at('Upload video')}
          </MenuItem>
        </div>
      )}
    </MenuPopover>
  );
}
