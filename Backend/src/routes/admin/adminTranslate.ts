/**
 * Express router mounted at `/api/admin/translate-fields` (see server.ts): POST / { target, fields } translates
 * admin-written Georgian texts into one site language for review (nothing is saved). Used by the nine-language editor of
 * courses and AI tool cards. SUPER_ADMIN / MANAGER. Logic: services/content/translateFields.ts.
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate, requireAdminRole, requireNotBannedOrDeleted } from '../../middleware/auth';
import { TARGET_LOCALES, TranslateFieldsError, translateFields } from '../../services/content/translateFields';
import { generateCoverImage } from '../../services/ai/aiAgentService';

const router = Router();
router.use(authenticate, requireNotBannedOrDeleted, requireAdminRole('SUPER_ADMIN', 'MANAGER'));

const bodySchema = z.object({
  target: z.enum(TARGET_LOCALES),
  fields: z.record(z.string().regex(/^[a-zA-Z]{1,30}$/), z.string().trim().min(1).max(8000))
    .refine((f) => Object.keys(f).length > 0 && Object.keys(f).length <= 8, 'Between 1 and 8 fields.'),
});

router.post('/', async (req: Request, res: Response) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid input.', errors: parsed.error.issues });
  try {
    res.json({ data: await translateFields(parsed.data.target, parsed.data.fields) });
  } catch (err) {
    console.error('[admin/translate-fields]', err instanceof Error ? err.message : err);
    res.status(502).json({ message: err instanceof TranslateFieldsError ? err.message : 'Translation failed. Please try again.' });
  }
});


const bannerSchema = z.object({
  titleKa: z.string().trim().max(200).optional(),
  titleEn: z.string().trim().max(200).optional(),
  descriptionKa: z.string().trim().max(1000).optional(),
  descriptionEn: z.string().trim().max(1000).optional(),
  badgeKa: z.string().trim().max(120).optional(),
  badgeEn: z.string().trim().max(120).optional(),
});

router.post('/banner', async (req: Request, res: Response) => {
  const parsed = bannerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: 'Invalid banner input.' });
  try {
    const d = parsed.data;
    const toTranslate: Record<string, string> = {};
    if (!d.titleEn && d.titleKa) toTranslate.title = d.titleKa;
    if (!d.descriptionEn && d.descriptionKa) toTranslate.description = d.descriptionKa;
    if (!d.badgeEn && d.badgeKa) toTranslate.badge = d.badgeKa;
    const tr = Object.keys(toTranslate).length ? await translateFields('en', toTranslate) : {};
    const title = d.titleEn || tr.title || d.titleKa || 'AI Tool';
    const desc = d.descriptionEn || tr.description || '';
    const badge = d.badgeEn || tr.badge || '';
    const concept = [
      `Modern SaaS promotional cover banner in English for "${title}"`,
      desc ? `- ${desc}` : '',
      badge ? `with a clean "${badge}" badge` : '',
      '16:10 wide layout, clean centered typography with generous top and bottom safe margins so nothing crops in a 2:1 card, rich studio gradient background.',
    ].filter(Boolean).join(' ');
    const url = await generateCoverImage(concept, 'cms');
    if (!url) return res.status(502).json({ message: 'Banner generation failed. Please try again.' });
    res.json({ data: { url, titleEn: title, descriptionEn: desc, badgeEn: badge } });
  } catch (err) {
    console.error('[admin/translate-fields/banner]', err instanceof Error ? err.message : err);
    res.status(502).json({ message: 'Banner generation failed. Please try again.' });
  }
});

export default router;
