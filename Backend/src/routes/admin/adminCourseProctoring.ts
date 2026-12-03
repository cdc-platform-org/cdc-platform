/**
 * Express router mounted at `/api/admin/course-proctoring` (see server.ts) — what the Focus Guard recorded for a course.
 * Endpoints:
 *   GET /:courseId/summary   learners ranked by warnings + the latest events (contains names and emails: admin only)
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { authenticate, requireNotBannedOrDeleted, requireAdminRole } from '../../middleware/auth';
import { getCourseProctoringSummary } from '../../services/courseProctoring';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

router.get('/:courseId/summary', async (req: Request, res: Response) => {
  const course = await prisma.course.findUnique({
    where: { id: req.params.courseId },
    select: { id: true, deliveryMode: true, proctoringEnabled: true, proctoringMaxWarnings: true },
  });
  if (!course) return res.status(404).json({ message: 'Course not found.' });
  res.json({ data: { course, ...(await getCourseProctoringSummary(course.id)) } });
});

export default router;
