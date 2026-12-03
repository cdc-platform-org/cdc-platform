/**
 * Express router mounted at `/api/childrens-books` (see server.ts), next to routes/childrensBook.ts.
 * Endpoints:
 *   PUT /:id/content — edit a finished book (title, dedication, blurb, page text); free, no AI.
 * Logic: services/childrensBook/bookFinishedEditService.ts. Schema: schemas/childrensBookEditSchemas.ts.
 */
import { Router, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { finishedBookContentSchema } from '../schemas/childrensBookEditSchemas';
import { applyFinishedBookEdits, BookEditError } from '../services/childrensBook/bookFinishedEditService';

const router = Router();

function loadBookWithPages(id: string) {
  return prisma.bookProject.findUnique({ where: { id }, include: { pages: { orderBy: { pageNumber: 'asc' } } } });
}

// Autosave target of the finished-book editor. Returns the fresh book so the
// page can show the new state (and the PDF going STALE) without a reload.
router.put('/:id/content', authenticate, async (req: Request, res: Response) => {
  const book = await loadBookWithPages(req.params.id);
  if (!book || book.userId !== req.user!.id) return res.status(404).json({ message: 'Book not found.' });

  const parsed = finishedBookContentSchema.safeParse(req.body ?? {});
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? 'Invalid input.' });

  try {
    await applyFinishedBookEdits(book, parsed.data);
  } catch (err) {
    if (err instanceof BookEditError) return res.status(err.status).json({ message: err.message, ...(err.code ? { code: err.code } : {}) });
    throw err;
  }
  res.json({ data: await loadBookWithPages(book.id) });
});

export default router;
