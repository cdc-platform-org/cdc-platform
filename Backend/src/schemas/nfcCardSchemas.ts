/**
 * Zod schemas for the admin NFC business-card endpoints (routes/admin/adminNfcCards.ts).
 * avatarUrl / vcardPhoto / secretToken / counters are deliberately NOT accepted here: the photo only comes through
 * the upload endpoint (so it is always our own square-cropped file), the token only from the generator.
 */
import { partialUpdate } from './partialUpdate';
import { z } from 'zod';
import { SOCIAL_KINDS, isHttpUrl } from '../services/nfcCards/socialLinks';

export const CARD_THEMES = ['cdc-neon', 'dark', 'light'] as const;
export type CardTheme = (typeof CARD_THEMES)[number];

// '' is how an emptied form field arrives; the service stores it as NULL.
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();

const httpUrl = z.string().trim().max(2048, 'The link is too long.').refine(isHttpUrl, 'Enter a full link starting with https://');
// An emptied form field can arrive as spaces: trim first so '' (= no value) is recognised before the strict rule runs.
const trimmed = (value: unknown) => (typeof value === 'string' ? value.trim() : value);
const optionalHttpUrl = z.preprocess(trimmed, z.union([httpUrl, z.literal('')]).optional().nullable());

const phoneNumber = z
  .string()
  .trim()
  .refine((value) => /^\+?[\d\s().-]+$/.test(value) && value.replace(/\D/g, '').length >= 5 && value.replace(/\D/g, '').length <= 15, {
    message: 'Enter a phone number such as +995 551 14 14 11.',
  });
const optionalPhone = z.preprocess(trimmed, z.union([phoneNumber, z.literal('')]).optional().nullable());

const optionalEmail = z.preprocess(trimmed, z.union([z.string().trim().email('Enter a valid e-mail address.').max(254), z.literal('')]).optional().nullable());

export const socialLinkSchema = z.object({
  id: z.string().trim().min(1).max(64).optional(),
  kind: z.enum(SOCIAL_KINDS),
  url: httpUrl,
  title: optionalText(60),
  order: z.number().int().min(0).max(1000).optional(),
});

export const nfcCardBodySchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the full name.').max(150),
  fullNameKa: optionalText(150),
  jobTitle: z.string().trim().min(2, 'Enter the job title.').max(150),
  jobTitleKa: optionalText(150),
  organization: optionalText(150),
  bio: optionalText(1000),
  bioKa: optionalText(1000),
  theme: z.enum(CARD_THEMES),
  phone: optionalPhone,
  whatsapp: optionalPhone,
  email: optionalEmail,
  websiteUrl: optionalHttpUrl,
  socialLinks: z.array(socialLinkSchema).max(12, 'At most 12 links.'),
  isActive: z.boolean(),
});

export const nfcCardCreateSchema = nfcCardBodySchema.extend({
  // Everything except the two required names is optional on create, so a minimal body is just { fullName, jobTitle }.
  theme: nfcCardBodySchema.shape.theme.optional().default('cdc-neon'),
  socialLinks: nfcCardBodySchema.shape.socialLinks.optional().default([]),
  isActive: z.boolean().optional().default(true),
});
export const nfcCardUpdateSchema = partialUpdate(nfcCardBodySchema);

export type NfcCardCreateInput = z.infer<typeof nfcCardCreateSchema>;
export type NfcCardUpdateInput = z.infer<typeof nfcCardUpdateSchema>;
export type SocialLinkInput = z.infer<typeof socialLinkSchema>;
