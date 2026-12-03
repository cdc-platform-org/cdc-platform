/**
 * @fileoverview What an update e-mail is ABOUT: event keys and the content behind them.
 *
 * An event key is "<type>:<id>" (course_published:<courseId>, live_training_published:<id>,
 * platform_update:<announcementId>). The queue only stores the key, and the content is read from the real row at
 * send time, so (a) a retry hours later needs no copy of the text, and (b) a course that was unpublished in the
 * meantime is not advertised (loadEventContent returns null and the row becomes SKIPPED).
 * Lives elsewhere: layout template.ts, the queue queue.ts.
 */
import { prisma } from '../../lib/prisma';

export type UpdateKind = 'course' | 'training' | 'update';
export type UpdateEventType = 'course_published' | 'live_training_published' | 'platform_update';

export const KIND_BY_EVENT_TYPE: Record<UpdateEventType, UpdateKind> = {
  course_published: 'course',
  live_training_published: 'training',
  platform_update: 'update',
};

export interface EventContent {
  kind: UpdateKind;
  ka: { title: string; summary: string };
  en: { title: string; summary: string };
  /** Site-relative path of the page the mail's button opens. */
  path: string;
  /** Workshop start (shown as a date line); null for courses and announcements. */
  startsAt: Date | null;
}

export function buildEventKey(type: UpdateEventType, id: string): string {
  return `${type}:${id}`;
}

export function parseEventKey(eventKey: string): { type: UpdateEventType; id: string } | null {
  const separator = eventKey.indexOf(':');
  if (separator < 1) return null;
  const type = eventKey.slice(0, separator);
  const id = eventKey.slice(separator + 1);
  if (!id || !(type in KIND_BY_EVENT_TYPE)) return null;
  return { type: type as UpdateEventType, id };
}

/** Plain, single-paragraph preview: tags stripped, whitespace collapsed, cut at a word boundary. */
function summarize(text: string | null | undefined, max = 280): string {
  const clean = (text ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 40))}…`;
}

export async function loadEventContent(eventKey: string): Promise<EventContent | null> {
  const parsed = parseEventKey(eventKey);
  if (!parsed) return null;

  if (parsed.type === 'course_published') {
    const course = await prisma.course.findUnique({
      where: { id: parsed.id },
      select: { title: true, titleEn: true, description: true, descriptionEn: true, status: true },
    });
    // Only advertise a course people can actually open.
    if (!course || course.status !== 'PUBLISHED') return null;
    return {
      kind: 'course',
      ka: { title: course.title, summary: summarize(course.description) },
      en: { title: course.titleEn ?? '', summary: summarize(course.descriptionEn) },
      path: `/courses/${parsed.id}`,
      startsAt: null,
    };
  }

  if (parsed.type === 'live_training_published') {
    const training = await prisma.liveTraining.findUnique({
      where: { id: parsed.id },
      select: { title: true, titleEn: true, description: true, descriptionEn: true, scheduledAt: true, published: true },
    });
    // A workshop that is hidden again, or already over, is not worth an "upcoming" mail.
    if (!training || !training.published || training.scheduledAt.getTime() < Date.now()) return null;
    return {
      kind: 'training',
      ka: { title: training.title, summary: summarize(training.description) },
      en: { title: training.titleEn ?? '', summary: summarize(training.descriptionEn) },
      path: `/live-trainings/${parsed.id}`,
      startsAt: training.scheduledAt,
    };
  }

  const announcement = await prisma.platformUpdateAnnouncement.findUnique({ where: { id: parsed.id } });
  if (!announcement) return null;
  return {
    kind: 'update',
    ka: { title: announcement.title, summary: summarize(announcement.body, 600) },
    en: { title: announcement.titleEn ?? '', summary: summarize(announcement.bodyEn, 600) },
    path: announcement.linkPath || '/',
    startsAt: null,
  };
}
