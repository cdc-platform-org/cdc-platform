/**
 * @fileoverview Public entry points of the update-notification feature (e-mails about new courses, workshops and
 * platform updates, sent only to users who opted in). Routes call the notify* functions AFTER their own database
 * write succeeded; they return immediately and everything else happens in the background.
 *
 * Lives elsewhere: queue.ts (fan-out, claim, send), dispatcher.ts (background loop), preferences.ts (opt-in and
 * unsubscribe), template.ts / copy.ts (the mail), routes/updateEmails.ts and routes/admin/adminUpdateAnnouncements.ts.
 * Transactional mail (registration, password reset, payments, certificates, exams) is a different code path in
 * integrations/emailService.ts and never reads the opt-in flag.
 */
import { prisma } from '../../lib/prisma';
import { buildEventKey, loadEventContent, UpdateEventType } from './events';
import { enqueueEvent, closeExhaustedRows, countDue } from './queue';
import { kickDispatch, track } from './dispatcher';

export { drainUpdateNotifications } from './dispatcher';

function announce(type: UpdateEventType, id: string, precheck?: () => Promise<boolean>): void {
  const eventKey = buildEventKey(type, id);
  track(
    (async () => {
      if (precheck && !(await precheck())) return;
      // Nothing worth announcing (course not public, workshop already over): do not queue rows only to skip them.
      if (!(await loadEventContent(eventKey))) {
        console.warn(`[updateNotifications] ${eventKey} has nothing to announce; not queued.`);
        return;
      }
      const queued = await enqueueEvent(eventKey, type);
      if (queued > 0) console.log(`[updateNotifications] ${eventKey}: queued for ${queued} subscriber(s).`);
      await kickDispatch();
    })(),
  );
}

/** A course was published for the first time (the caller checks the status change). */
export function notifyCoursePublished(courseId: string): void {
  announce('course_published', courseId, async () => {
    // A course that already has students was live before: un-publishing it for a fix and publishing it again is
    // not "a new course" (there is no publishedAt column to ask instead).
    const students = await prisma.courseEnrollment.count({ where: { courseId } });
    if (students > 0) console.log(`[updateNotifications] course ${courseId} already has students; not announced as new.`);
    return students === 0;
  });
}

/** A live training / workshop was published for the first time. */
export function notifyLiveTrainingPublished(trainingId: string): void {
  announce('live_training_published', trainingId);
}

/** An admin chose to announce a platform update (see adminUpdateAnnouncements.ts). */
export function notifyPlatformUpdate(announcementId: string): void {
  announce('platform_update', announcementId);
}

/** Cron entry: close exhausted rows, restart the background loop for anything still due, report the backlog. */
export async function sweepUpdateNotifications(): Promise<{ closed: number; due: number }> {
  const closed = await closeExhaustedRows();
  const due = await countDue();
  if (due > 0) track(kickDispatch());
  return { closed, due };
}

/** Counts per event for the admin page (last 30 days). */
export async function summarizeRecentEvents() {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const rows = await prisma.updateNotificationLog.groupBy({
    by: ['eventKey', 'eventType', 'status'],
    where: { createdAt: { gte: since } },
    _count: { _all: true },
  });
  const events = new Map<string, { eventKey: string; eventType: string; counts: Record<string, number> }>();
  for (const row of rows) {
    const entry = events.get(row.eventKey) ?? { eventKey: row.eventKey, eventType: row.eventType, counts: {} };
    entry.counts[row.status] = row._count._all;
    events.set(row.eventKey, entry);
  }
  return [...events.values()];
}
