/**
 * Express router mounted at `/api/admin/update-announcements` (see server.ts).
 * The admin's opt-in way to e-mail subscribers about a big platform change or an important edit of an existing
 * course. Small edits send nothing; only this explicit announcement does.
 * Endpoints:
 *   GET /    subscriber count, recent announcements and the send status of recent automatic events
 *   POST /   announce a platform update to everyone who opted in (sent in the background, once per text)
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { platformUpdateSchema } from '../../schemas/updateEmailSchemas';
import { createAnnouncement } from '../../services/updateNotifications/announcements';
import { buildEventKey } from '../../services/updateNotifications/events';
import { notifyPlatformUpdate, summarizeRecentEvents } from '../../services/updateNotifications';
import { logAdminAction } from '../../services/account/auditLogService';

const router = Router();
router.use(authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

// Mirrors the recipient rule of the queue (services/updateNotifications/queue.ts) for the "will reach N people" hint.
const subscriberWhere = {
  emailUpdatesOptIn: true,
  status: 'APPROVED' as const,
  isBanned: false,
  deletionRequestedAt: null,
  dataPurgedAt: null,
};

router.get('/', async (_req: Request, res: Response) => {
  const [subscribers, announcements, events] = await Promise.all([
    prisma.user.count({ where: subscriberWhere }),
    prisma.platformUpdateAnnouncement.findMany({ orderBy: { createdAt: 'desc' }, take: 20 }),
    summarizeRecentEvents(),
  ]);
  const byKey = new Map(events.map((event) => [event.eventKey, event.counts]));
  res.json({
    data: {
      subscribers,
      announcements: announcements.map((announcement) => ({
        ...announcement,
        delivery: byKey.get(buildEventKey('platform_update', announcement.id)) ?? {},
      })),
      events,
    },
  });
});

router.post('/', async (req: Request, res: Response) => {
  const result = platformUpdateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { announcement, created } = await createAnnouncement(result.data, req.user!.id);
  if (!created) return res.status(409).json({ message: 'This exact update was already announced.', data: announcement });
  const recipients = await prisma.user.count({ where: subscriberWhere });
  // After the row exists; returns at once, the sending happens in the background.
  notifyPlatformUpdate(announcement.id);
  await logAdminAction({
    action: 'updateAnnouncement.create',
    targetType: 'PlatformUpdateAnnouncement',
    targetId: announcement.id,
    performedById: req.user!.id,
    metadata: { recipients },
  });
  res.status(201).json({ data: { announcement, recipients } });
});

export default router;
