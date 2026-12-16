/**
 * Course catalog and admin course CRUD: public list/detail/syllabus,
 * GET /mine (my enrolled courses with progress), create/update/delete and
 * thumbnail/promo media uploads.
 */
import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import path from 'path';
import { prisma } from '../../lib/prisma';
import { authenticate, optionalAuthenticate, requireAdminRole } from '../../middleware/auth';
import { hideMoneyFromNonSuperAdmin } from '../../middleware/moneyVisibility';
import { uploadImage, deleteManagedImage } from '../../services/integrations/imageStorage';
import { BunnyStorageUploadError } from '../../services/integrations/bunnyStorage';
import { courseCreateSchema, courseUpdateSchema } from '../../schemas/courseSchemas';
import { getBunnyEmbedUrl } from '../../services/integrations/bunnyStreamService';
import { lessonVideoUrls } from '../../services/learning/lessonVideos';
import { withCurrentPrice, validateCourseDiscount } from '../../services/learning/coursePricing';
import { withCourseRatings } from '../../services/learning/learningRatingService';
import { notifyCoursePublished } from '../../services/updateNotifications';
import { forceDeleteCourse } from '../../services/learning/courseForceDeletion';
import { withFreeLessons } from '../../services/learning/freeLessons';
import { checkCourseAccess, toPrismaDiscountEndDate, toPrismaDiscountBadgeText, withCapacityInfo, withDeliveryModeRules } from './shared';
import { deleteOriginalFile, purgeLibrary } from '../../services/materialRights/purge';
import { signEmbedUrl } from '../../services/integrations/bunnySignedEmbed';

// '' from the admin form means "remove this image": store null, leave an omitted field untouched.
const COURSE_IMAGE_FIELDS = ['thumbnailUrl', 'coverImageUrl', 'thumbnailUrlEn', 'coverImageUrlEn'] as const;
function emptyImageToNull(data: Partial<Record<(typeof COURSE_IMAGE_FIELDS)[number], string>>) {
  const out: Partial<Record<(typeof COURSE_IMAGE_FIELDS)[number], null>> = {};
  for (const key of COURSE_IMAGE_FIELDS) if (data[key] === '') out[key] = null;
  return out;
}

// The same link can sit in two fields or two courses (it can be pasted), so a file is freed only once nothing uses it.
async function freeUnusedCourseImage(url: string) {
  // Matched without "?v=2"-style suffixes: those still point at the same stored file. Over-matching only keeps a file.
  const file = { startsWith: url.split(/[?#]/)[0] };
  const used = await prisma.course.count({ where: { OR: [{ thumbnailUrl: file }, { coverImageUrl: file }, { thumbnailUrlEn: file }, { coverImageUrlEn: file }, { mentorAvatarUrl: file }] } });
  if (!used) await deleteManagedImage(url);
}

const router = Router();

router.get('/', optionalAuthenticate, async (req, res) => {
  const admin = req.query.includeDrafts === 'true' && req.user
    ? await prisma.user.findUnique({ where: { id: req.user.id }, select: { adminRole: true, role: true } }) : null;
  const includeDrafts = admin?.role === 'SuperAdmin' || admin?.adminRole === 'SUPER_ADMIN' || admin?.adminRole === 'MANAGER';
  const courses = await prisma.course.findMany({
    where: includeDrafts ? {} : { status: 'PUBLISHED' },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { enrollments: true } } },
  });
  res.json({ data: await withCourseRatings(await withFreeLessons(courses.map((c) => withCurrentPrice(withCapacityInfo(c))))) });
});

// Student's own enrolled courses + per-course progress, for the dashboard
// overview/"My Courses" tab. Registered before GET /:id for the same
// route-ordering reason as /gigs/mine.
router.get('/mine', authenticate, async (req: Request, res: Response) => {
  const enrollments = await prisma.courseEnrollment.findMany({
    where: { userId: req.user!.id },
    include: { course: true },
    orderBy: { grantedAt: 'desc' },
  });
  const courseIds = enrollments.map((e) => e.courseId);

  // Previously 3 queries PER enrollment (lesson count, completed-lesson
  // count, certificate lookup) — 3N+1 total for a student with N courses.
  // Batched below into 3 queries total regardless of N: one for every
  // lesson id in every enrolled course, one for which of those this user
  // has completed, one for certificates across all of them at once.
  const [sections, certificates] = await Promise.all([
    prisma.courseSection.findMany({
      where: { courseId: { in: courseIds } },
      select: { courseId: true, lessons: { select: { id: true } } },
    }),
    prisma.courseCertificate.findMany({ where: { userId: req.user!.id, courseId: { in: courseIds } } }),
  ]);

  const lessonIdsByCourse = new Map<string, string[]>();
  for (const section of sections) {
    const ids = lessonIdsByCourse.get(section.courseId) ?? [];
    ids.push(...section.lessons.map((l) => l.id));
    lessonIdsByCourse.set(section.courseId, ids);
  }
  const allLessonIds = sections.flatMap((s) => s.lessons.map((l) => l.id));
  const completedProgress = allLessonIds.length
    ? await prisma.lessonProgress.findMany({
        where: { completed: true, userId: req.user!.id, lessonId: { in: allLessonIds } },
        select: { lessonId: true },
      })
    : [];
  const completedLessonIds = new Set(completedProgress.map((p) => p.lessonId));
  const certificateByCourse = new Map(certificates.map((c) => [c.courseId, c]));

  const data = enrollments.map((enrollment) => {
    const lessonIds = lessonIdsByCourse.get(enrollment.courseId) ?? [];
    const totalLessons = lessonIds.length;
    const completedLessons = lessonIds.filter((id) => completedLessonIds.has(id)).length;
    const percent = totalLessons === 0 ? 0 : Math.round((completedLessons / totalLessons) * 100);
    const certificate = certificateByCourse.get(enrollment.courseId);
    return {
      course: withCurrentPrice(enrollment.course),
      progress: { totalLessons, completedLessons, percent },
      hasCertificate: !!certificate,
      grantedAt: enrollment.grantedAt,
      verificationCode: certificate?.verificationCode ?? null,
      certificateIssuedAt: certificate?.issuedAt ?? null,
      certificateDownloadCount: certificate?.downloadCount ?? 0,
    };
  });

  res.json({ data });
});

router.get('/:id', optionalAuthenticate, async (req, res) => {
  const owned = req.query.learning === 'true' && req.user
    ? (await checkCourseAccess(req.user.id, req.params.id)).allowed : false;
  const course = await prisma.course.findFirst({
    where: { id: req.params.id, ...(owned ? {} : { status: 'PUBLISHED' }) },
    include: { _count: { select: { enrollments: true } } },
  });
  if (!course) {
    return res.status(404).json({ message: 'Course not found.' });
  }
  const [data] = await withCourseRatings([withCurrentPrice(withCapacityInfo(course))]);
  res.json({ data: { ...data, introVideoUrl: signEmbedUrl(data.introVideoUrl) } });
});

// Public status of an AI-led course's weekly-refreshed knowledge (shown in
// the course hero). Returns { data: null } for courses without an agent.
router.get('/:id/agent-status', async (req, res) => {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId: req.params.id } });
  if (!config) return res.json({ data: null });
  const active = config.activeKnowledgeVersionId
    ? await prisma.courseKnowledgeVersion.findUnique({
        where: { id: config.activeKnowledgeVersionId },
        select: { version: true, publishedAt: true, _count: { select: { items: true } } },
      })
    : null;
  res.json({
    data: {
      updateIntervalDays: config.updateIntervalDays,
      targetLanguage: config.targetLanguage,
      supportedLocales: config.supportedLocales,
      descriptionByLocale: config.descriptionByLocale ?? null,
      mentorCourseId: config.mentorCourseId,
      knowledgeVersion: active?.version ?? null,
      knowledgeItems: active?._count.items ?? 0,
      lastUpdatedAt: active?.publishedAt ?? null,
      nextUpdateAt: config.autoUpdateEnabled ? config.nextKnowledgeUpdateAt : null,
    },
  });
});

// Public curriculum outline (section/lesson titles + durations only — no
// video embed URLs) for the course details page's syllabus preview, so a
// visitor can see what they'd be buying before enrolling. Deliberately
// separate from GET /:id/curriculum (authenticated, requires enrollment,
// includes playable video embeds).
router.get('/:id/syllabus', async (req, res) => {
  const course = await prisma.course.findFirst({ where: { id: req.params.id, status: 'PUBLISHED' }, select: { id: true } });
  if (!course) return res.status(404).json({ message: 'Course not found.' });
  const sections = await prisma.courseSection.findMany({
    where: { courseId: req.params.id },
    orderBy: { order: 'asc' },
    include: {
      lessons: {
        orderBy: { order: 'asc' },
        select: { id: true, title: true, durationSeconds: true, isFreePreview: true, bunnyVideoId: true, generatedContent: true },
      },
    },
  });
  res.json({
    data: sections.map((section) => ({
      id: section.id,
      title: section.title,
      // embedUrl is only ever populated for isFreePreview lessons — this
      // route is public (no `authenticate`), so a non-preview lesson's
      // video must never be reachable through it regardless of bunnyVideoId.
      // generatedContent (quiz keys and other admin material) must never be spread into this public response.
      lessons: section.lessons.map(({ bunnyVideoId, generatedContent, ...lesson }) => ({
        ...lesson,
        embedUrl: lesson.isFreePreview && bunnyVideoId ? getBunnyEmbedUrl(bunnyVideoId) : null,
        videos: lesson.isFreePreview ? lessonVideoUrls({ bunnyVideoId, generatedContent }) : {},
      })),
    })),
  });
});

router.post('/', authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin, async (req, res) => {
  // Prices are SUPER_ADMIN-only (moneyVisibility.ts already dropped any
  // price the caller sent). A lower tier's course starts unpriced and as a
  // DRAFT, so it can't go live as an accidental free course.
  if (req.adminRole !== 'SUPER_ADMIN' && req.body && typeof req.body === 'object') {
    req.body.originalPrice = 0;
    req.body.status = 'DRAFT';
    // Included AI tools are paid products given away free — a pricing decision.
    delete req.body.aiToolKeys;
  }
  const result = courseCreateSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const discountError = validateCourseDiscount(result.data.originalPrice, result.data.discountPercent, result.data.isOnSale);
  if (discountError) return res.status(400).json({ message: discountError });

  const course = await prisma.course.create({
    data: {
      ...withDeliveryModeRules(result.data),
      ...emptyImageToNull(result.data),
      discountEndDate: toPrismaDiscountEndDate(result.data.discountEndDate),
      discountBadgeText: toPrismaDiscountBadgeText(result.data.discountBadgeText),
    },
  });
  // Created straight as PUBLISHED = its first publish. Background job; the response does not wait for any e-mail.
  if (course.status === 'PUBLISHED') notifyCoursePublished(course.id);
  res.status(201).json({ data: withCurrentPrice(course) });
});

router.put('/:id', authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin, async (req, res) => {
  // Included AI tools (Course.aiToolKeys) give paid tools away: SUPER_ADMIN only, like prices.
  if (req.adminRole !== 'SUPER_ADMIN' && req.body && typeof req.body === 'object') delete req.body.aiToolKeys;
  const result = courseUpdateSchema.safeParse(req.body);
  if (!result.success) {
    return res.status(400).json({ errors: result.error.issues });
  }

  const existing = await prisma.course.findUnique({ where: { id: req.params.id } });
  if (!existing) return res.status(404).json({ message: 'Course not found.' });

  // A partial update may touch only one of originalPrice/discountPercent/
  // isOnSale — validate against the values the row will actually have once
  // this update lands, not just whatever happened to be in this request body.
  const discountError = validateCourseDiscount(
    result.data.originalPrice ?? existing.originalPrice,
    result.data.discountPercent !== undefined ? result.data.discountPercent : existing.discountPercent,
    result.data.isOnSale ?? existing.isOnSale
  );
  if (discountError) return res.status(400).json({ message: discountError });

  // Publishing a still-unpriced course is a pricing decision — only
  // SUPER_ADMIN may do it (already-published free courses stay editable).
  if (
    req.adminRole !== 'SUPER_ADMIN' &&
    result.data.status === 'PUBLISHED' &&
    existing.status !== 'PUBLISHED' &&
    existing.originalPrice === 0
  ) {
    return res.status(403).json({ message: 'Only a Super Admin can publish a course that has no price yet.' });
  }

  try {
    const course = await prisma.course.update({
      where: { id: req.params.id },
      data: {
        ...withDeliveryModeRules(result.data, existing.deliveryMode),
        ...emptyImageToNull(result.data),
        discountEndDate: toPrismaDiscountEndDate(result.data.discountEndDate),
        discountBadgeText: toPrismaDiscountBadgeText(result.data.discountBadgeText),
      },
    });
    // A removed image: free the stored file too (only files we uploaded are touched by deleteManagedImage).
    for (const key of COURSE_IMAGE_FIELDS) {
      if (result.data[key] === '' && existing[key]) freeUnusedCourseImage(existing[key] as string).catch(() => {});
    }
    // Only the moment a course BECOMES published notifies subscribers. Re-saving a published course changes
    // nothing here, and a restore from ARCHIVED is not a new course (the event key also stops any repeat).
    if (course.status === 'PUBLISHED' && existing.status !== 'PUBLISHED' && existing.status !== 'ARCHIVED') {
      notifyCoursePublished(course.id);
    }
    res.json({ data: withCurrentPrice(course) });
  } catch (err: any) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Course not found.' });
    }
    throw err;
  }
});

const deleteCourse = async (req: Request, res: Response) => {
  const force = req.query.force === 'true';
  if (force && req.adminRole !== 'SUPER_ADMIN') return res.status(403).json({ code: 'FORCE_FORBIDDEN', message: 'იძულებითი წაშლა მხოლოდ სუპერ ადმინისტრატორს შეუძლია.' });
  try {
    let libraryId: string | null = null;
    let storedFiles: string[] = [];
    const result = await prisma.$transaction(async (tx) => {
      const id = req.params.id;
      await tx.$queryRaw`SELECT id FROM courses WHERE id = ${id} FOR UPDATE`;
      const course = await tx.course.findUnique({ where: { id }, select: { id: true, status: true } });
      if (!course) return { code: 'NOT_FOUND', message: 'კურსი ვერ მოიძებნა.' };
      // Read under the course lock, before the toolkit row cascades away; purged only once the delete has committed.
      libraryId = (await tx.courseToolkit.findUnique({ where: { courseId: id }, select: { libraryId: true } }))?.libraryId ?? null;
      // SUPER_ADMIN force: no status/records/payment guard — see services/learning/courseForceDeletion.ts.
      if (force) {
        storedFiles = await forceDeleteCourse(tx, id, req.user!.id);
        return { code: 'DELETED', message: '' };
      }
      const [bog, stripe, enrollments, students, passes, orders, manualGrants] = await Promise.all([
        tx.bogPayment.findMany({ where: { OR: [{ purpose: 'COURSE', referenceId: id }, { referenceId: { endsWith: `:${id}` } }] }, select: { id: true, status: true, amount: true, giftCardAmount: true, _count: { select: { refunds: true } } } }),
        tx.stripePayment.findMany({ where: { OR: [{ purpose: 'COURSE', referenceId: id }, { referenceId: { endsWith: `:${id}` } }] }, select: { id: true, status: true, amount: true } }),
        tx.courseEnrollment.count({ where: { courseId: id } }),
        tx.courseEnrollment.count({ where: { courseId: id, user: { role: { not: 'SuperAdmin' }, adminRole: null } } }),
        tx.learningPass.findMany({ where: { courseId: id }, select: { id: true, paymentRef: true } }),
        tx.order.findMany({ where: { courses: { some: { id } } }, select: { id: true, status: true, courses: { select: { id: true } } } }),
        tx.auditLog.count({ where: { action: 'finance.course.manual-grant', targetType: 'CourseEnrollment', targetId: { endsWith: `:${id}` } } }),
      ]);
      const reasons = [students && `სტუდენტის ჩარიცხვა: ${students}`, enrollments > students && `ადმინისტრატორის ჩარიცხვა: ${enrollments - students}`, passes.length && `სასწავლო წვდომა: ${passes.length}`, orders.length && `შეკვეთა: ${orders.length}`, (bog.length + stripe.length) && `გადახდის ჩანაწერი: ${bog.length + stripe.length}`, manualGrants && `ხელით მინიჭებული ფინანსური წვდომა: ${manualGrants}`].filter(Boolean);
      if (reasons.length) return { code: 'COURSE_HAS_RECORDS', message: `წაშლა დაბლოკილია. დაკავშირებულია: ${reasons.join('; ')}.` };
      await tx.courseCertificate.deleteMany({ where: { courseId: id } });
      await tx.courseEnrollment.deleteMany({ where: { courseId: id } });
      await tx.learningTrial.updateMany({ where: { courseId: id }, data: { courseId: null } });
      await tx.course.delete({ where: { id } });
      return { code: 'DELETED', message: '' };
    // Force reads after the course lock must see a checkout that committed while we waited for it, which a
    // Serializable snapshot (taken before the wait) would miss.
    }, { isolationLevel: force ? 'ReadCommitted' : 'Serializable', timeout: 30_000 });
    if (result.code !== 'DELETED') return res.status(result.code === 'NOT_FOUND' ? 404 : 409).json(result);
    await purgeLibrary(libraryId, req.user!.id);
    for (const file of storedFiles) await deleteOriginalFile(file);
    res.status(204).send();
  } catch (err: any) {
    if (err.code === 'P2025') {
      return res.status(404).json({ message: 'Course not found.' });
    }
    throw err;
  }
};

router.delete('/:id', authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin, deleteCourse);
export const adminCourseDeletionRouter = Router();
adminCourseDeletionRouter.delete('/:id', authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin, deleteCourse);

const thumbnailUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image uploads are allowed.'));
  },
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
});

router.post(
  '/:id/thumbnail',
  authenticate,
  requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin,
  (req: Request, res: Response, next: NextFunction) => {
    thumbnailUpload.single('thumbnail')(req, res, (err: any) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'The image exceeds 10MB. Please choose a smaller file.' });
      }
      return res.status(400).json({ message: err.message || 'Only image uploads are allowed.' });
    });
  },
  async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    const course = await prisma.course.findUnique({ where: { id: req.params.id }, select: { thumbnailUrl: true } });
    if (!course) return res.status(404).json({ message: 'Course not found.' });

    const filename = `course-${req.params.id}-${Date.now()}${path.extname(req.file.originalname)}`;
    try {
      const url = await uploadImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        folderName: 'course-thumbnails',
        filename,
      });
      const updated = await prisma.course.update({ where: { id: req.params.id }, data: { thumbnailUrl: url } });

      if (course.thumbnailUrl && course.thumbnailUrl !== url) {
        freeUnusedCourseImage(course.thumbnailUrl).catch(() => {});
      }

      res.status(201).json({ data: withCurrentPrice(updated) });
    } catch (err) {
      const message = err instanceof BunnyStorageUploadError ? err.message : 'Thumbnail upload failed. Please try again.';
      res.status(500).json({ message });
    }
  }
);

router.post(
  '/:id/cover-image',
  authenticate,
  requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin,
  (req: Request, res: Response, next: NextFunction) => {
    thumbnailUpload.single('coverImage')(req, res, (err: any) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'The image exceeds 10MB. Please choose a smaller file.' });
      }
      return res.status(400).json({ message: err.message || 'Only image uploads are allowed.' });
    });
  },
  async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    const course = await prisma.course.findUnique({ where: { id: req.params.id }, select: { coverImageUrl: true } });
    if (!course) return res.status(404).json({ message: 'Course not found.' });

    const filename = `course-cover-${req.params.id}-${Date.now()}${path.extname(req.file.originalname)}`;
    try {
      const url = await uploadImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        folderName: 'course-covers',
        filename,
      });
      const updated = await prisma.course.update({ where: { id: req.params.id }, data: { coverImageUrl: url } });

      if (course.coverImageUrl && course.coverImageUrl !== url) {
        freeUnusedCourseImage(course.coverImageUrl).catch(() => {});
      }

      res.status(201).json({ data: withCurrentPrice(updated) });
    } catch (err) {
      const message = err instanceof BunnyStorageUploadError ? err.message : 'Cover image upload failed. Please try again.';
      res.status(500).json({ message });
    }
  }
);

router.post(
  '/:id/mentor-avatar',
  authenticate,
  requireAdminRole('SUPER_ADMIN', 'MANAGER'), hideMoneyFromNonSuperAdmin,
  (req: Request, res: Response, next: NextFunction) => {
    thumbnailUpload.single('mentorAvatar')(req, res, (err: any) => {
      if (!err) return next();
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ message: 'The image exceeds 10MB. Please choose a smaller file.' });
      }
      return res.status(400).json({ message: err.message || 'Only image uploads are allowed.' });
    });
  },
  async (req: Request, res: Response) => {
    if (!req.file) return res.status(400).json({ message: 'No file was selected.' });
    const course = await prisma.course.findUnique({ where: { id: req.params.id }, select: { mentorAvatarUrl: true } });
    if (!course) return res.status(404).json({ message: 'Course not found.' });

    const filename = `course-mentor-${req.params.id}-${Date.now()}${path.extname(req.file.originalname)}`;
    try {
      const url = await uploadImage({
        buffer: req.file.buffer,
        mimetype: req.file.mimetype,
        folderName: 'course-mentors',
        filename,
      });
      const updated = await prisma.course.update({ where: { id: req.params.id }, data: { mentorAvatarUrl: url } });

      if (course.mentorAvatarUrl && course.mentorAvatarUrl !== url) {
        freeUnusedCourseImage(course.mentorAvatarUrl).catch(() => {});
      }

      res.status(201).json({ data: withCurrentPrice(updated) });
    } catch (err) {
      const message = err instanceof BunnyStorageUploadError ? err.message : 'Mentor avatar upload failed. Please try again.';
      res.status(500).json({ message });
    }
  }
);

export default router;
