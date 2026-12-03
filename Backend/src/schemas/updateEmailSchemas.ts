/**
 * Zod schemas for the update-e-mail feature: the dashboard toggle and the admin "platform update" announcement.
 * Registration has its own fields in authSchemas.ts.
 */
import { z } from 'zod';
import { UPDATE_LOCALES } from '../services/updateNotifications/locales';
import { normalizeLinkPath } from '../services/updateNotifications/announcements';

// The user id is deliberately NOT part of this schema: it always comes from the login token.
export const emailPreferencesSchema = z.object({
  emailUpdatesOptIn: z.boolean(),
  // The site language the user is browsing in, so the mails are written in it.
  locale: z.enum(UPDATE_LOCALES).optional(),
});

export const platformUpdateSchema = z.object({
  title: z.string().trim().min(3).max(120),
  titleEn: z.string().trim().max(120).optional(),
  body: z.string().trim().min(10).max(1500),
  bodyEn: z.string().trim().max(1500).optional(),
  // A site path ("/courses/<id>") or an https address on the site's own domain; anything else is refused.
  linkPath: z
    .string()
    .trim()
    .max(300)
    .optional()
    .refine((value) => !value || normalizeLinkPath(value) !== null, { message: 'Link must be a path on this site or a cdc.org.ge address.' }),
});
