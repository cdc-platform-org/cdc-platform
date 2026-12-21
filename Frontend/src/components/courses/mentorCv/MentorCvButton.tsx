/**
 * "CV / Experience" on a live workshop's mentor card (catalog card and course page). With an experience summary it opens
 * MentorCvDialog; with only a link it goes straight to the CV in a new tab; with neither it renders nothing
 * (rules: utils/courseMentorCv.ts).
 */
import { useCallback, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { ExternalLink, FileText } from 'lucide-react';
import type { Course } from '../../../types/lms';
import { courseMentorCv } from '../../../utils/courseMentorCv';
import MentorCvDialog from './MentorCvDialog';

const SIZE = {
  sm: 'min-h-7 gap-1 rounded-md px-2 py-1 text-[11px]',
  md: 'min-h-10 gap-2 rounded-lg px-3.5 py-2 text-sm',
};

export default function MentorCvButton({ course, lang, size = 'md', className = '' }: { course: Course; lang: 'ka' | 'en'; size?: keyof typeof SIZE; className?: string }) {
  const { t } = useTranslation('courses');
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const cv = courseMentorCv(course, lang);
  if (!cv) return null;

  const style = `inline-flex w-fit items-center border border-cdc-border bg-cdc-surface font-bold text-cdc-primary-ink no-underline transition-colors hover:border-cdc-primary hover:bg-cdc-primary-soft cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cdc-primary ${SIZE[size]} ${className}`;
  const icon = size === 'sm' ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0';

  if (!cv.experience && cv.url) {
    return (
      <a href={cv.url} target="_blank" rel="noopener noreferrer" className={style} data-testid="mentor-cv-link">
        <FileText className={icon} aria-hidden="true" />{t('mentorCv.button')}
        <span className="sr-only">: {course.mentorName} ({t('mentorCv.newTab')})</span>
        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
      </a>
    );
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className={style} data-testid="mentor-cv-button">
        <FileText className={icon} aria-hidden="true" />{t('mentorCv.button')}<span className="sr-only">: {course.mentorName}</span>
      </button>
      {open && <MentorCvDialog course={course} cv={cv} onClose={close} />}
    </>
  );
}
