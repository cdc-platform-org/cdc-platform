/**
 * "Lego Aia" personal courses - small shared pieces: priority badge, error text from an API error code, days-left label.
 * Exports: PRIORITY_ORDER, PriorityBadge, errorText, daysLeftText, CourseTitleLink, InlineMarkdown.
 * Everything the learner reads comes from the `personalCourses` namespace (public/locales/<lang>/personalCourses.json); the server only
 * ever sends codes (priority, lock reason, advice reason, error code), never prose, so every language gets the same behaviour.
 */
import Link from 'next/link';
import { TFunction } from 'i18next';
import { Priority, problemOf } from '../../services/personalCourseService';

export const PRIORITY_ORDER: Priority[] = ['FOCUS_NOW', 'ACTIVE', 'BACKLOG'];

const BADGE_CLASS: Record<Priority, string> = {
  FOCUS_NOW: 'border-orange-200 bg-orange-50 text-orange-700',
  ACTIVE: 'border-cdc-border bg-cdc-primary-soft text-cdc-primary-ink',
  BACKLOG: 'border-slate-200 bg-slate-100 text-slate-700',
};

export function PriorityBadge({ priority, t }: { priority: Priority; t: TFunction }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${BADGE_CLASS[priority]}`}>{t(`priority.${priority}.badge`)}</span>;
}

const KNOWN_ERRORS = new Set(['PLAN_REQUIRED', 'COURSE_LIMIT', 'BACKLOG_FULL', 'ACTIVE_FULL', 'NEEDS_MONTHLY', 'COURSE_CLOSED', 'AI_UNAVAILABLE', 'DAILY_LIMIT', 'NOT_IN_PLAN', 'MONTHLY_AI_BUDGET', 'CHAT_FULL', 'LOCKED', 'TRIAL_EMAIL_UNVERIFIED', 'TRIAL_ALREADY_USED', 'TRIAL_NETWORK_LIMIT', 'KNOWLEDGE_GAP', 'COURSE_FULL']);

/** The learner-facing text of a failed call: a known code gets its own sentence, anything else the generic one (no raw server text). */
export function errorText(t: TFunction, err: unknown): string {
  const { code } = problemOf(err);
  return code && KNOWN_ERRORS.has(code) ? t(`errors.${code}`) : t('errors.generic');
}

export function daysLeftText(t: TFunction, daysLeft: number | null): string | null {
  if (daysLeft === null) return null;
  if (daysLeft < 0) return t('course.deadlinePast');
  if (daysLeft === 0) return t('course.deadlineToday');
  return t('course.daysLeft', { days: daysLeft });
}

export function CourseTitleLink({ id, title }: { id: string; title: string }) {
  return (
    <Link href={`/dashboard/my-learning/${id}`} className="font-bold text-cdc-ink no-underline hover:underline">
      {title}
    </Link>
  );
}

// AI text (lesson body, quiz, mentor replies) often carries inline Markdown. Only **bold**, *italic* and `code` are turned
// into React elements; everything else stays a plain string, so React escapes it and no HTML from the model is ever parsed.
// A marker must hug its text (`2 * 3 * 4` stays as typed); unclosed markers are left as they are.
const INLINE_MD = /(`[^`\n]+`|\*\*[^*\s](?:[^*\n]*[^*\s])?\*\*|\*[^*\s](?:[^*\n]*[^*\s])?\*)/g;

export function InlineMarkdown({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  const parts = text.split(INLINE_MD);
  return (
    <>
      {parts.map((part, i) => {
        // split() with one capture group puts the matches at the odd indexes.
        if (i % 2 === 0) return part;
        if (part.startsWith('`')) return <code key={i} className="rounded bg-slate-100 px-1 font-mono text-[0.9em] dark:bg-slate-800">{part.slice(1, -1)}</code>;
        if (part.startsWith('**')) return <strong key={i} className="font-bold">{part.slice(2, -2)}</strong>;
        return <em key={i}>{part.slice(1, -1)}</em>;
      })}
    </>
  );
}
