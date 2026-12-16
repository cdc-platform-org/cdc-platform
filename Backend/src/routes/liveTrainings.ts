/**
 * Express router mounted at `/api/live-trainings` (see server.ts).
 * Endpoints:
 *   GET /mine
 *   GET /
 *   GET /:id
 *   POST /:id/register
 *   POST /:id/enroll
 *   DELETE /:id/enroll
 */
import { isMeetingLinkVisible } from '../services/learning/liveTrainingMeetingLink';
import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { authenticate, optionalAuthenticate, requireNotBannedOrDeleted } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { liveTrainingRegisterSchema } from '../schemas/liveTrainingSchemas';
import { sendLiveTrainingRegistrationEmail, sendLiveTrainingEnrollmentEmail } from '../services/integrations/emailService';
import { sendRegistrationStatusWhatsApp, formatWhatsAppDate } from '../services/integrations/whatsappService';
import { resolveNotificationLocale } from '../utils/notificationLocale';
import { withCurrentLiveTrainingPrice, LiveTrainingPricingInput } from '../services/learning/liveTrainingPricing';
import { withTrainingRatings } from '../services/learning/learningRatingService';
import { lockLearningTarget, countPendingLearningSeats, reserveLearningCheckout } from '../services/payments/learningCheckoutService';
import { isLiveTrainingEnded, notEndedLiveTrainingWhere, LIVE_TRAINING_ENDED_MESSAGE } from '../services/learning/liveTrainingSchedule';
import { signEmbedUrl } from '../services/integrations/bunnySignedEmbed';

const router = Router();

// Anonymous prospective trainees — same budget as StudioInquiry's, generous
// enough for a real visitor retrying a typo, tight enough to blunt a
// scripted spam flood.
const registerRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: 'Too many registrations submitted. Please try again later.',
});

// Only a logged-in SUPER_ADMIN/MANAGER sees an unpublished (draft) training
// — same posture as routes/blog.ts/routes/tutorials.ts's canViewDrafts.
async function canViewDrafts(req: Request): Promise<boolean> {
  if (!req.user) return false;
  const user = await prisma.user.findUnique({ where: { id: req.user.id }, select: { adminRole: true } });
  return user?.adminRole === 'SUPER_ADMIN' || user?.adminRole === 'MANAGER';
}

// registeredCount is always the live lead + active-enrollment count (via
// _count), never a stored counter — a training only ever has a handful of
// registrations, so counting on every read is cheap and can't drift out of
// sync the way a manually-maintained counter could. Leads and enrollments
// are two independent registration paths (anonymous phone callback vs.
// authenticated self-serve, see LiveTrainingEnrollment's own comment) that
// both consume real seats, so capacity has to account for both.
const enrollmentCountSelect = { where: { status: { not: 'CANCELLED' as const } } };

function withCapacity<T extends { minCapacity: number; maxCapacity: number; _count: { leads: number; enrollments: number } }>(training: T) {
  const { _count, ...rest } = training;
  const registeredCount = _count.leads + _count.enrollments;
  return {
    ...rest,
    registeredCount,
    seatsRemaining: Math.max(0, training.maxCapacity - registeredCount),
    isFull: registeredCount >= training.maxCapacity,
    minThresholdMet: registeredCount >= training.minCapacity,
  };
}

// Same composition as adminLiveTrainings.ts's own withCapacityAndPrice — see
// that file's comment. Public list/detail responses need currentPrice/
// saleActive too, since that's what the course/live-training cards render.
function withCapacityAndPrice<
  T extends { minCapacity: number; maxCapacity: number; _count: { leads: number; enrollments: number } } & LiveTrainingPricingInput
>(training: T) {
  return withCurrentLiveTrainingPrice(withCapacity(training));
}

// Meeting-link time window: services/learning/liveTrainingMeetingLink.ts.

// Public list/detail responses use this explicit allow-list instead of
// returning the whole row. The join links (meetingUrl, classroomUrl,
// recordingUrl) and internal review fields are deliberately NOT here: the
// list used to return them to anyone, so a paid session's Zoom/Meet and
// Classroom links were readable without paying. A new column is private
// until someone adds it here on purpose.
const publicTrainingSelect = {
  id: true,
  title: true,
  titleEn: true,
  description: true,
  descriptionEn: true,
  category: true,
  scheduledAt: true,
  price: true,
  discountPercent: true,
  discountEndDate: true,
  isOnSale: true,
  discountBadgeText: true,
  priceType: true,
  durationMonths: true,
  thumbnailUrl: true,
  thumbnailUrlEn: true,
  videoUrl: true,
  scheduleDays: true,
  trainerVideoUrl: true,
  mediaConsentFormUrl: true,
  minCapacity: true,
  maxCapacity: true,
  published: true,
  language: true,
  synopsisStatus: true,
  synopsisKa: true,
  synopsisEn: true,
  synopsisRu: true,
  startDate: true,
  endDate: true,
  convertedToCourseId: true,
  format: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { leads: true, enrollments: enrollmentCountSelect } },
} satisfies Prisma.LiveTrainingSelect;

type TrainingLinks = { meetingUrl: string | null; classroomUrl: string | null; recordingUrl: string | null };
const NO_LINKS: TrainingLinks = { meetingUrl: null, classroomUrl: null, recordingUrl: null };

// Who may see a training's join links on the detail page, and when:
//  - admin team (SUPER_ADMIN/MANAGER), the trainer who created it and any
//    assigned trainer: always (they run the session);
//  - an ACTIVE enrollee: meeting/classroom links only inside the time window
//    (isMeetingLinkVisible), the recording any time;
//  - a COMPLETED enrollee: the recording only;
//  - everyone else (anonymous, not enrolled, cancelled): nothing.
// Same rules as GET /mine, which is what the student dashboard uses.
async function trainingLinksFor(req: Request, trainingId: string, isStaff: boolean): Promise<{ links: TrainingLinks; isEnrolled: boolean }> {
  if (!req.user) return { links: NO_LINKS, isEnrolled: false };
  const userId = req.user.id;
  const [row, enrollment] = await Promise.all([
    prisma.liveTraining.findUnique({
      where: { id: trainingId },
      select: {
        meetingUrl: true, classroomUrl: true, recordingUrl: true, startDate: true, endDate: true, createdByUserId: true,
        trainerAssignments: { where: { trainerProfile: { userId } }, select: { id: true } },
      },
    }),
    prisma.liveTrainingEnrollment.findUnique({
      where: { userId_liveTrainingId: { userId, liveTrainingId: trainingId } },
      select: { status: true },
    }),
  ]);
  const isEnrolled = enrollment?.status === 'ACTIVE' || enrollment?.status === 'COMPLETED';
  if (!row) return { links: NO_LINKS, isEnrolled };
  const runsIt = isStaff || row.createdByUserId === userId || row.trainerAssignments.length > 0;
  if (runsIt) return { links: { meetingUrl: row.meetingUrl, classroomUrl: row.classroomUrl, recordingUrl: row.recordingUrl }, isEnrolled };
  if (enrollment?.status === 'ACTIVE') {
    const open = isMeetingLinkVisible(row);
    return {
      links: { meetingUrl: open ? row.meetingUrl : null, classroomUrl: open ? row.classroomUrl : null, recordingUrl: row.recordingUrl },
      isEnrolled,
    };
  }
  if (enrollment?.status === 'COMPLETED') return { links: { ...NO_LINKS, recordingUrl: row.recordingUrl }, isEnrolled };
  return { links: NO_LINKS, isEnrolled };
}

// Registered ahead of GET /:id below — "mine" would otherwise be swallowed
// by that route as if it were a training id.
router.get('/mine', authenticate, async (req: Request, res: Response) => {
  const enrollments = await prisma.liveTrainingEnrollment.findMany({
    where: { userId: req.user!.id, status: { in: ['ACTIVE', 'COMPLETED'] } },
    include: {
      liveTraining: {
        include: {
          certificates: { where: { userId: req.user!.id }, select: { verificationCode: true } },
          // The open final exam, if the trainer/admin published one.
          examSessions: { where: { status: 'ACTIVE' }, select: { title: true, candidateToken: true, durationMinutes: true }, orderBy: { createdAt: 'desc' }, take: 1 },
        },
      },
    },
    orderBy: { liveTraining: { scheduledAt: 'asc' } },
  });

  res.json({
    data: enrollments.map((e) => ({
      enrollmentId: e.id,
      status: e.status,
      enrolledAt: e.enrolledAt,
      completedAt: e.completedAt,
      liveTrainingId: e.liveTraining.id,
      title: e.liveTraining.title,
      titleEn: e.liveTraining.titleEn,
      scheduledAt: e.liveTraining.scheduledAt,
      startDate: e.liveTraining.startDate,
      endDate: e.liveTraining.endDate,
      meetingUrl: isMeetingLinkVisible(e.liveTraining) ? e.liveTraining.meetingUrl : null,
      classroomUrl: isMeetingLinkVisible(e.liveTraining) ? e.liveTraining.classroomUrl : null,
      recordingUrl: signEmbedUrl(e.liveTraining.recordingUrl),
      certificateCode: e.liveTraining.certificates[0]?.verificationCode ?? null,
      finalExam: e.status === 'ACTIVE' && e.liveTraining.examSessions[0]
        ? { title: e.liveTraining.examSessions[0].title, token: e.liveTraining.examSessions[0].candidateToken, durationMinutes: e.liveTraining.examSessions[0].durationMinutes }
        : null,
    })),
  });
});

router.get('/', optionalAuthenticate, async (req: Request, res: Response) => {
  const { category } = req.query;
  const includeDrafts = await canViewDrafts(req);
  const trainings = await prisma.liveTraining.findMany({
    where: {
      ...(category ? { category: String(category) } : {}),
      // The public list is "scheduled" trainings, so finished ones drop off.
      // Admins (includeDrafts) still see everything for management.
      ...(includeDrafts ? {} : { published: true, ...notEndedLiveTrainingWhere() }),
    },
    select: publicTrainingSelect,
    orderBy: { scheduledAt: 'asc' },
  });
  // The list never carries join links, not even for an enrollee — the
  // dashboard reads them from GET /mine, the detail page from GET /:id.
  res.json({ data: await withTrainingRatings(trainings.map((t) => ({ ...withCapacityAndPrice(t), ...NO_LINKS, isEnded: isLiveTrainingEnded(t) }))) });
});

router.get('/:id', optionalAuthenticate, async (req: Request, res: Response) => {
  const includeDrafts = await canViewDrafts(req);
  const training = await prisma.liveTraining.findFirst({
    where: { id: req.params.id, ...(includeDrafts ? {} : { published: true }) },
    select: publicTrainingSelect,
  });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });

  // isEnrolled is server-verified, not inferred from any client-side action —
  // the frontend used to only ever know "enrolled" from its own in-session
  // button click, so reloading this page (or a real payment landing via a
  // separate BOG/Stripe redirect round-trip) never showed the true state.
  // Links are null unless trainingLinksFor() allows them. Anonymous: all false/null.
  const { links, isEnrolled } = await trainingLinksFor(req, training.id, includeDrafts);

  // The detail page stays reachable after the end (enrollees still need the
  // recording); isEnded lets the UI replace register/pay with an "ended" notice.
  const [data] = await withTrainingRatings([{ ...withCapacityAndPrice(training), ...links, isEnrolled, isEnded: isLiveTrainingEnded(training) }]);
  res.json({ data: { ...data, videoUrl: signEmbedUrl(data.videoUrl), trainerVideoUrl: signEmbedUrl(data.trainerVideoUrl), recordingUrl: signEmbedUrl(data.recordingUrl) } });
});

// Broadcasts to every admin-team member — same pattern as blogAgentService's
// notifyAdmins — so whoever checks the leads list first sees it, rather than
// one fixed recipient.
async function notifyAdminsOfNewLead(trainingTitle: string, leadName: string): Promise<void> {
  const admins = await prisma.user.findMany({ where: { adminRole: { not: null } }, select: { id: true } });
  if (admins.length === 0) return;
  await prisma.notification.createMany({
    data: admins.map((a) => ({
      userId: a.id,
      title: 'ახალი რეგისტრაცია ტრენინგზე',
      message: `${leadName} დარეგისტრირდა „${trainingTitle}"-ზე.`,
      type: 'LIVE_TRAINING',
    })),
  });
}

router.post('/:id/register', registerRateLimit, async (req: Request, res: Response) => {
  const result = liveTrainingRegisterSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ message: result.error.issues[0]?.message, errors: result.error.issues });

  // locale isn't a LiveTrainingLead column — it exists purely to pick the
  // notification language below, split out here so it never reaches Prisma.
  const { locale: rawLocale, ...leadData } = result.data;
  const locale = resolveNotificationLocale(rawLocale);

  const registration = await prisma.$transaction(async (tx) => {
    // Use the same row lock as checkout/free enrollment so the final seat
    // cannot be claimed by two registration paths concurrently.
    await lockLearningTarget(tx, 'LIVE_TRAINING', req.params.id);
    const training = await tx.liveTraining.findFirst({
      where: { id: req.params.id, published: true },
      include: { _count: { select: { leads: true, enrollments: enrollmentCountSelect } } },
    });
    if (!training) return { error: 'Live training not found.', status: 404 } as const;
    if (isLiveTrainingEnded(training)) return { error: LIVE_TRAINING_ENDED_MESSAGE, status: 409 } as const;
    const existing = await tx.liveTrainingLead.findFirst({
      where: { liveTrainingId: training.id, phone: leadData.phone },
    });
    // A retry should acknowledge the saved lead without reserving another
    // seat or duplicating email/WhatsApp notifications.
    if (existing) return { training, lead: existing, duplicate: true } as const;
    const pendingSeats = await countPendingLearningSeats(tx, 'LIVE_TRAINING', training.id);
    if (training._count.leads + training._count.enrollments + pendingSeats >= training.maxCapacity) {
      return { error: 'This training is fully booked.', status: 409 } as const;
    }
    const lead = await tx.liveTrainingLead.create({ data: { liveTrainingId: training.id, ...leadData } });
    return { training, lead, duplicate: false } as const;
  });
  if (registration.status !== undefined) return res.status(registration.status).json({ message: registration.error });
  const { training, lead } = registration;
  if (registration.duplicate) return res.status(200).json({ data: { id: lead.id } });

  notifyAdminsOfNewLead(training.title, lead.name).catch((err) =>
    console.error('[liveTrainings] notifyAdminsOfNewLead failed:', err)
  );
  // Fire-and-forget, same posture as notifyAdminsOfNewLead above — a
  // Resend outage must never fail (or even slow down) the registration
  // itself; sendEmail's own try/catch already prevents a thrown error, this
  // just guards the astronomically unlikely case of a bug upstream of that.
  if (lead.email) {
    sendLiveTrainingRegistrationEmail({
      email: lead.email,
      userName: lead.name,
      courseTitle: training.title,
      startDate: training.startDate ?? training.scheduledAt,
      liveTrainingId: training.id,
      locale,
    }).catch((err) => console.error('[liveTrainings] sendLiveTrainingRegistrationEmail failed:', err));
  }
  sendRegistrationStatusWhatsApp({
    phone: lead.phone,
    firstName: lead.name,
    itemTitle: training.title,
    scheduleText: formatWhatsAppDate(training.startDate ?? training.scheduledAt, locale),
    // A lead-capture registration always precedes payment — this training
    // may be free (see the separate /enroll self-serve path below for that
    // case) or paid; either way nothing has been charged yet at this point.
    paymentStatus: 'PENDING',
    locale,
  }).catch((err) => console.error('[liveTrainings] sendRegistrationStatusWhatsApp failed:', err));

  res.status(201).json({ data: { id: lead.id } });
});

// ============================================================
// ENROLLMENTS — authenticated self-serve alternative to the anonymous
// lead-capture form above. Independent registration paths on purpose (see
// LiveTrainingEnrollment's own schema comment); both consume the same
// capacity pool. GET /mine is registered earlier, above GET /:id.
// ============================================================

// FREE trainings only — this used to grant an ACTIVE LiveTrainingEnrollment
// (and the frontend's "You are enrolled!" banner) unconditionally, with no
// price/payment check at all, so a priced training (e.g. 300 GEL) could be
// "enrolled" into for free with one click. A priced training must go
// through POST /payments/checkout/live-training/:id (BOG) or
// /payments/stripe/checkout/live-training/:id (Stripe) instead — the
// LiveTrainingEnrollment there is only ever created by
// liveTrainingSaleService.completeLiveTrainingPurchase, once the gateway
// actually confirms payment.
router.post('/:id/enroll', authenticate, requireNotBannedOrDeleted, async (req: Request, res: Response) => {
  const training = await prisma.liveTraining.findFirst({
    where: { id: req.params.id, published: true },
    include: { _count: { select: { leads: true, enrollments: enrollmentCountSelect } } },
  });
  if (!training) return res.status(404).json({ message: 'Live training not found.' });
  if (isLiveTrainingEnded(training)) return res.status(409).json({ message: LIVE_TRAINING_ENDED_MESSAGE });
  if (training.price && training.price > 0) {
    return res.status(400).json({ message: 'This training requires payment. Please use the registration & payment option.' });
  }

  // The shared lock protects free seats against concurrent lead capture,
  // paid checkout and reactivation of an earlier cancelled enrollment.
  const enrollment = await reserveLearningCheckout({
    userId: req.user!.id, purpose: 'LIVE_TRAINING', referenceId: training.id, amount: 0,
  }, (tx) => tx.liveTrainingEnrollment.upsert({
    where: { userId_liveTrainingId: { userId: req.user!.id, liveTrainingId: training.id } },
    create: { userId: req.user!.id, liveTrainingId: training.id },
    update: { status: 'ACTIVE', enrolledAt: new Date(), completedAt: null },
  }));

  // Self-serve enroll has no lead-form field to carry a locale (unlike
  // /register), so the frontend sends it as a small request body instead
  // (see liveTrainingService.ts's enrollInLiveTraining) — the site's
  // currently-active locale at the moment the student clicked Enroll.
  const enrollLocale = resolveNotificationLocale(typeof req.body?.locale === 'string' ? req.body.locale : undefined);

  // req.user only carries id/role/email (see middleware/auth.ts) — name
  // isn't in the JWT payload, so it needs its own lookup for the email's
  // {{userName}}. Fire-and-forget, same posture as the /register email above.
  prisma.user
    .findUnique({ where: { id: req.user!.id }, select: { name: true, email: true, phone: true } })
    .then((user) => {
      if (!user) return;
      sendLiveTrainingEnrollmentEmail({
        email: user.email,
        userName: user.name,
        courseTitle: training.title,
        startDate: training.startDate,
        meetLink: training.meetingUrl,
        classroomLink: training.classroomUrl,
        locale: enrollLocale,
      }).catch((err) => console.error('[liveTrainings] sendLiveTrainingEnrollmentEmail failed:', err));
      // No phone on file (User.phone is optional) simply skips the
      // WhatsApp send — email above already covers the notification.
      if (user.phone) {
        sendRegistrationStatusWhatsApp({
          phone: user.phone,
          firstName: user.name,
          itemTitle: training.title,
          scheduleText: formatWhatsAppDate(training.startDate, enrollLocale),
          // This endpoint is FREE-trainings-only (see its own guard above)
          // and enrolls immediately — nothing was ever pending here.
          paymentStatus: 'PAID',
          locale: enrollLocale,
          accessNote:
            training.meetingUrl || training.classroomUrl
              ? [training.meetingUrl, training.classroomUrl].filter(Boolean).join(' | ')
              : undefined,
        }).catch((err) => console.error('[liveTrainings] sendRegistrationStatusWhatsApp failed:', err));
      }
    })
    .catch((err) => console.error('[liveTrainings] enrollment-notification user lookup failed:', err));

  res.status(201).json({ data: enrollment });
});

router.delete('/:id/enroll', authenticate, async (req: Request, res: Response) => {
  const existing = await prisma.liveTrainingEnrollment.findUnique({
    where: { userId_liveTrainingId: { userId: req.user!.id, liveTrainingId: req.params.id } },
  });
  if (!existing || existing.status === 'CANCELLED') {
    return res.status(404).json({ message: 'You are not enrolled in this training.' });
  }
  if (existing.status === 'COMPLETED') {
    return res.status(400).json({ message: 'This cohort is already complete — enrollment can no longer be cancelled.' });
  }
  await prisma.liveTrainingEnrollment.update({ where: { id: existing.id }, data: { status: 'CANCELLED' } });
  res.status(204).send();
});

export default router;
