/**
 * Express router mounted at `/api/educator-hub/materials` (see server.ts):
 * a teacher's saved Educator Hub results ("My materials").
 * Endpoints: GET / (q, type, page), GET /:id, POST / (save), PATCH /:id,
 * POST /:id/duplicate, DELETE /:id. Only the owner can see or change a material.
 * Logic: services/educator/teacherMaterialService.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireApproved } from '../middleware/auth';
import {
  MATERIAL_TYPES, saveTeacherMaterial, listTeacherMaterials, getTeacherMaterial,
  updateTeacherMaterial, duplicateTeacherMaterial, deleteTeacherMaterial,
} from '../services/educator/teacherMaterialService';

const router = Router();
router.use(authenticate, requireApproved);

router.get('/', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : undefined;
  const type = typeof req.query.type === 'string' && (MATERIAL_TYPES as readonly string[]).includes(req.query.type) ? req.query.type : undefined;
  const page = Math.max(1, Math.min(1000, Math.floor(Number(req.query.page) || 1)));
  const { items, total } = await listTeacherMaterials(req.user!.id, { q: q || undefined, type, take: 30, skip: (page - 1) * 30 });
  res.json({ data: { items, total, page, pageSize: 30 } });
});

router.get('/:id', async (req: Request, res: Response) => {
  const material = await getTeacherMaterial(req.user!.id, req.params.id);
  if (!material) return res.status(404).json({ message: 'Material not found.' });
  res.json({ data: material });
});

const contentSchema = z.unknown().optional().refine(value => value === undefined || JSON.stringify(value).length <= 400_000, 'Content too large.');
const saveSchema = z.object({
  type: z.enum(MATERIAL_TYPES),
  title: z.string().trim().min(1).max(200),
  subject: z.string().trim().max(200).optional(),
  grade: z.string().trim().max(50).optional(),
  body: z.string().min(1).max(200_000),
  content: contentSchema,
});

router.post('/', async (req: Request, res: Response) => {
  const parsed = saveSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', errors: parsed.error.errors });
  const created = await saveTeacherMaterial(req.user!.id, parsed.data);
  res.status(201).json({ data: created });
});

// content: structured data the editor needs to reopen a material (e.g. the
// edited year-plan rows), kept beside the Markdown body.
const patchSchema = z.object({ title: z.string().trim().min(1).max(200).optional(), body: z.string().min(1).max(200_000).optional(), content: contentSchema })
  .refine(value => value.title !== undefined || value.body !== undefined || value.content !== undefined, 'Nothing to update.');

router.patch('/:id', async (req: Request, res: Response) => {
  const parsed = patchSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ code: 'VALIDATION', errors: parsed.error.errors });
  const updated = await updateTeacherMaterial(req.user!.id, req.params.id, parsed.data);
  if (!updated) return res.status(404).json({ message: 'Material not found.' });
  res.json({ data: updated });
});

router.post('/:id/duplicate', async (req: Request, res: Response) => {
  const suffix = typeof req.body?.suffix === 'string' ? req.body.suffix.slice(0, 20) : '(copy)';
  const copy = await duplicateTeacherMaterial(req.user!.id, req.params.id, suffix);
  if (!copy) return res.status(404).json({ message: 'Material not found.' });
  res.status(201).json({ data: copy });
});

router.delete('/:id', async (req: Request, res: Response) => {
  if (!await deleteTeacherMaterial(req.user!.id, req.params.id)) return res.status(404).json({ message: 'Material not found.' });
  res.status(204).send();
});

export default router;
