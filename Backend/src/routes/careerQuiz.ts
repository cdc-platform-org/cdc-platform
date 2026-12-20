/**
 * Express router mounted at `/api/career-quiz` (see server.ts) — read-only archive of the retired /career-test form.
 * Endpoints:
 *   GET /mine
 *
 * The form and its POST /submit (with the deterministic report engine and the Zod schema behind it) were removed
 * in 2026-12: new career checks go through Aia's free diagnostic (/skill-test, routes/skillDiagnostic.ts). Old rows in
 * career_quiz_submissions stay so a user can still reread their past results; nothing writes new ones.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';

const router = Router();

// For the /dashboard/career-quiz "ჩემი კარიერული ტესტი" tab — every past
// result this user has ever gotten, newest first.
router.get('/mine', authenticate, async (req: Request, res: Response) => {
  const submissions = await prisma.careerQuizSubmission.findMany({
    where: { userId: req.user!.id },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ data: submissions });
});

export default router;
