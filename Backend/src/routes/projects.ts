/**
 * Express router mounted at `/api/projects` (see server.ts).
 * Endpoints:
 *   GET /
 *   GET /:id
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { sanitizeProjectHtml } from '../services/content/sanitizeProjectHtml';

const router = Router();

// Public showcase — PUBLISHED only, newest event first. No pagination yet
// (same posture as success-stories/studio-cases at this content volume).
router.get('/', async (_req: Request, res: Response) => {
  const projects = await prisma.project.findMany({
    where: { status: 'PUBLISHED' },
    orderBy: { date: 'desc' },
  });
  // Sanitized again on the way out: rows saved before the write-time sanitizer existed may still hold script/handlers.
  res.json({ data: projects.map((p) => ({ ...p, fullContent: sanitizeProjectHtml(p.fullContent) })) });
});

router.get('/:id', async (req: Request, res: Response) => {
  const project = await prisma.project.findFirst({ where: { id: req.params.id, status: 'PUBLISHED' } });
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ data: { ...project, fullContent: sanitizeProjectHtml(project.fullContent) } });
});

export default router;
