/**
 * Express router mounted at `/api/projects` (see server.ts).
 * Endpoints:
 *   GET /
 *   GET /:id
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import type { Project } from '@prisma/client';
import { sanitizeProjectHtml } from '../services/content/sanitizeProjectHtml';
import { publicProjectVideos } from '../services/content/projectVideos';

const router = Router();

// Sanitized again on the way out: rows saved before the write-time sanitizer existed may still hold script/handlers.
// Videos: only well-formed entries, Bunny player links signed for a few hours (services/content/projectVideos.ts).
// Only what the page shows: no internal ids such as the author's (createdById).
const forPublic = (p: Project) => ({
  id: p.id,
  title: p.title,
  date: p.date,
  location: p.location,
  shortDescription: p.shortDescription,
  fullContent: sanitizeProjectHtml(p.fullContent),
  coverImage: p.coverImage,
  galleryImages: p.galleryImages,
  videos: publicProjectVideos(p.videos),
  status: p.status,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

// Public showcase — PUBLISHED only, newest event first. No pagination yet
// (same posture as success-stories/studio-cases at this content volume).
router.get('/', async (_req: Request, res: Response) => {
  const projects = await prisma.project.findMany({
    where: { status: 'PUBLISHED' },
    orderBy: { date: 'desc' },
  });
  res.json({ data: projects.map(forPublic) });
});

router.get('/:id', async (req: Request, res: Response) => {
  const project = await prisma.project.findFirst({ where: { id: req.params.id, status: 'PUBLISHED' } });
  if (!project) return res.status(404).json({ message: 'Project not found.' });
  res.json({ data: forPublic(project) });
});

export default router;
