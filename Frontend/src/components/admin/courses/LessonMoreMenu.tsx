/**
 * The secondary "⋯" settings popover of one lesson row: generation formats (AI Auto), Bunny video ID, free preview,
 * subtitles (CC) and study notes, the details panel and delete. The handlers live in LessonRow.tsx; this file only lays
 * them out. The formats checklist itself is LessonFormatPicker.tsx.
 */
import { at } from '../../../i18n/admin';
import type { AdminLesson } from '../../../types/lms';
import { LessonFormatPicker } from './LessonFormatPicker';
import type { LessonSelection } from './lessonSelection';
import { MenuHeading, MenuItem, MenuPopover } from './MenuPopover';

type JobStatus = AdminLesson['subtitlesStatus'];

const STATUS_MARK: Record<string, string> = { COMPLETED: '✓', FAILED: '✕', PROCESSING: '…' };
const statusClass = (s: JobStatus) =>
  s === 'COMPLETED'
    ? 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-900'
    : s === 'FAILED'
    ? 'text-red-600 bg-red-50 border-red-200 dark:text-red-300 dark:bg-red-950/40 dark:border-red-900'
    : 'text-amber-600 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-900';

function JobChip({ status, label, title }: { status: JobStatus; label: string; title?: string }) {
  if (!status) return null;
  return (
    <span title={title} className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${statusClass(status)}`}>
      {label} {STATUS_MARK[status] ?? '⏳'}
    </span>
  );
}

export function LessonMoreMenu({ lesson, selection, auto, onSelection, onResetSelection, onBunnyId, togglingPreview, onTogglePreview, regeneratingSubtitles, onRegenerateSubtitles, detailsOpen, onDetails, onDelete }: {
  lesson: AdminLesson;
  selection: LessonSelection;
  auto: boolean;
  onSelection: (selection: LessonSelection) => void;
  onResetSelection: () => void;
  onBunnyId: () => void;
  togglingPreview: boolean;
  onTogglePreview: () => void;
  regeneratingSubtitles: boolean;
  onRegenerateSubtitles: () => void;
  detailsOpen: boolean;
  onDetails: () => void;
  onDelete: () => void;
}) {
  return (
    <MenuPopover
      label={at('More lesson actions')}
      triggerClassName="inline-flex h-7 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-base leading-none text-slate-600 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
      trigger={<span aria-hidden>⋯</span>}
    >
      {(close) => (
        <div className="space-y-0.5">
          <MenuHeading>{at('Generation formats')}</MenuHeading>
          <LessonFormatPicker selection={selection} lesson={lesson} auto={auto} onChange={onSelection} onReset={onResetSelection} />

          <MenuHeading>{at('Video')}</MenuHeading>
          <MenuItem onClick={() => { onBunnyId(); close(); }} hint={at('Enter Bunny Stream Video ID or Embed URL…')}>
            {at('Set Bunny Video ID')}
          </MenuItem>
          <button
            type="button"
            role="switch"
            aria-checked={lesson.isFreePreview}
            onClick={onTogglePreview}
            disabled={togglingPreview}
            title={at('Toggle whether this lesson is watchable without purchasing')}
            className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left font-medium text-slate-800 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:opacity-50 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <span>{togglingPreview ? '…' : lesson.isFreePreview ? at('🔓 Free Preview') : at('🔒 Paid Only')}</span>
            <span aria-hidden className={`relative h-4 w-7 rounded-full transition-colors ${lesson.isFreePreview ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`}>
              <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${lesson.isFreePreview ? 'left-3.5' : 'left-0.5'}`} />
            </span>
          </button>

          <MenuHeading>{at('Subtitles & notes')}</MenuHeading>
          {(lesson.subtitlesStatus || lesson.conspectusStatus) && (
            <div className="flex flex-wrap gap-1.5 px-2.5 py-1">
              <JobChip status={lesson.subtitlesStatus} label={at('CC')} title={lesson.subtitlesStatus === 'FAILED' ? lesson.subtitlesError ?? undefined : at('Auto-generated ka/en/ru captions')} />
              <JobChip status={lesson.conspectusStatus} label="📝" title={lesson.conspectusStatus === 'FAILED' ? lesson.conspectusError ?? undefined : at('Auto-generated ka/en/ru study notes')} />
            </div>
          )}
          {lesson.bunnyVideoId ? (
            <MenuItem
              onClick={onRegenerateSubtitles}
              disabled={regeneratingSubtitles || lesson.subtitlesStatus === 'PROCESSING'}
              hint={at("Re-run ka/en/ru subtitle generation for this lesson's video")}
            >
              {regeneratingSubtitles ? at('Regenerating…') : at('🔁 CC')}
            </MenuItem>
          ) : (
            <p className="px-2.5 py-1 text-[11px] text-slate-500 dark:text-slate-400">{at('Subtitles are made once the lesson has a video.')}</p>
          )}
          <MenuItem onClick={() => { onDetails(); close(); }} hint={at('Translation, resources, assignment prompt, conspectus')}>
            {detailsOpen ? at('Hide details') : at('Edit details')}
          </MenuItem>

          <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
          <MenuItem danger onClick={() => { close(); onDelete(); }}>{at('Delete')}</MenuItem>
        </div>
      )}
    </MenuPopover>
  );
}
