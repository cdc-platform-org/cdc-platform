/**
 * The mentor's experience: photo, name, position, the admin's Markdown summary and the external CV link if there is one.
 * A portal on <body> (course cards clip their overflow); page scroll is locked, Tab stays inside, Esc / backdrop / close
 * button close it and focus returns to the opener. Bottom sheet on phones, centred card from `sm` up.
 */
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'next-i18next';
import { ExternalLink, X } from 'lucide-react';
import type { Course } from '../../../types/lms';
import type { MentorCv } from '../../../utils/courseMentorCv';
import MarkdownContent from '../../shared/MarkdownContent';

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex="0"]';

export default function MentorCvDialog({ course, cv, onClose }: { course: Course; cv: MentorCv; onClose: () => void }) {
  const { t } = useTranslation('courses');
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const pressedOnBackdrop = useRef(false);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    const { overflow, paddingRight } = document.body.style;
    document.body.style.overflow = 'hidden';
    if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`; // no layout jump when the scrollbar disappears
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onClose(); return; }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0];
      const last = items[items.length - 1];
      const inside = dialogRef.current.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !inside)) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      document.body.style.paddingRight = paddingRight;
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [onClose]);

  return createPortal(
    // Closes only when the press also started on the backdrop: selecting text and releasing outside must not close it.
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/70 backdrop-blur-sm sm:items-center sm:p-4" role="presentation" data-testid="mentor-cv-dialog"
      onMouseDown={(e) => { pressedOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (pressedOnBackdrop.current && e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="flex max-h-[88dvh] w-full flex-col rounded-t-2xl border border-cdc-border bg-cdc-surface text-left text-cdc-ink shadow-2xl sm:max-w-xl sm:rounded-2xl">
        <div className="flex items-start gap-4 border-b border-cdc-border p-5 sm:p-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {course.mentorAvatarUrl && <img src={course.mentorAvatarUrl} alt="" className="h-16 w-16 shrink-0 rounded-2xl object-cover" />}
          <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <p className="text-xs font-bold text-cdc-primary-ink">{t('mentorCv.button')}</p>
            <h2 id={titleId} className="mt-1 text-lg font-extrabold leading-snug">{course.mentorName}</h2>
            {course.mentorTitle && <p className="mt-1 text-sm text-cdc-muted">{course.mentorTitle}</p>}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label={t('mentorCv.close')} className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cdc-border bg-cdc-surface text-cdc-ink transition-colors hover:bg-cdc-primary-soft cursor-pointer">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        {/* Focusable so a long summary can be scrolled from the keyboard. */}
        {cv.experience && <div tabIndex={0} role="group" aria-labelledby={titleId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6"><MarkdownContent content={cv.experience} /></div>}
        {cv.url && (
          <div className="border-t border-cdc-border p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
            <a href={cv.url} target="_blank" rel="noopener noreferrer" className="learning-primary w-full no-underline">
              {t('mentorCv.openFull')}<span className="sr-only"> ({t('mentorCv.newTab')})</span><ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
