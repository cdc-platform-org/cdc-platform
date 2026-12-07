/**
 * Service (CMS). Exports: aiaTextsSchema, AiaTextsContent, AIA_TEXTS_PAGE.
 * Validation of the admin-editable texts of the Aia landing page, stored in SiteContent (page "aia-texts", no migration needed).
 * Shape: { schemaVersion: 1, texts: { "<translation key>": { ka?: string, en?: string } } }. Keys are the keys of the
 * `aiaLanding` locale namespace (e.g. "hero.title"); a missing or empty value means "use the built-in translation".
 * Values are plain text (React escapes them), so only length and key shape are checked.
 * Read by the public page through GET /api/site-content/aia-texts; written through PUT /api/admin/cms/aia-texts.
 */
import { z } from 'zod';

export const AIA_TEXTS_PAGE = 'aia-texts';

const text = z.string().trim().max(600).optional();

export const aiaTextsSchema = z.object({
  schemaVersion: z.literal(1),
  texts: z.record(
    z.string().regex(/^[A-Za-z0-9_.]{1,80}$/, 'Invalid text key.'),
    z.object({ ka: text, en: text }).strict(),
  ).refine((value) => Object.keys(value).length <= 200, { message: 'Too many texts.' }),
}).strict();

export type AiaTextsContent = z.infer<typeof aiaTextsSchema>;
