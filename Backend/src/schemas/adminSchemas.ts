import { z } from 'zod';
import { CERT_LANGS } from '../services/learning/certificateLangs';
export const rejectUserSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export const banUserSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export const setAdminRoleSchema = z.object({
  adminRole: z.enum(['SUPER_ADMIN', 'MANAGER', 'MODERATOR']).nullable(),
});
// Generic counterpart to POST /users/:id/approve|reject — same two real
// transitions, but as one PATCH so the admin UI can offer a single Status
// dropdown instead of two separate buttons. `reason` only applies going to
// REJECTED (mirrors rejectUserSchema above); harmless if sent otherwise,
// since the route only reads it for that one transition.
export const updateUserStatusSchema = z.object({
  status: z.enum(['PENDING_APPROVAL', 'APPROVED', 'REJECTED']),
  reason: z.string().trim().max(500).optional(),
});
// Base platform Role (Student/Mentor/SuperAdmin/Client) — distinct from
// AdminRole above, which gates the separate admin-panel-access tier
// (see /admin-panel/team). `role: 'SuperAdmin'` is its own independent
// privilege check used across ~14 route files (invoices.ts, hrSupport.ts,
// gigs.ts, vacancies.ts, etc.), so the route applying this schema adds an
// extra SUPER_ADMIN-only gate specifically around that value — this schema
// only validates shape/membership, not who's allowed to set what.
export const updateUserRoleSchema = z.object({
  role: z.enum(['Student', 'Mentor', 'SuperAdmin', 'Client']),
});
export const addTeamMemberSchema = z.object({
  email: z.string().email(),
  adminRole: z.enum(['SUPER_ADMIN', 'MANAGER', 'MODERATOR']),
});
export const moderateListingSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
// AI Agents Suite trial extension (PATCH /api/admin/users/:id/ai-trial) —
// discriminated on `mode` so each shape only carries the field it needs:
// "extend" adds N days on top of whichever is later (now, or the current
// expiry — so extending an already-active trial stacks, but extending an
// expired one starts fresh from today, not from a stale past date);
// "set" pins an exact expiry (the admin's date picker); "unlimited" flips
// the account to aiSubscriptionActive instead of a fake far-future date.
export const updateAiTrialSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('extend'), days: z.number().int().positive().max(3650) }),
  z.object({ mode: z.literal('set'), date: z.string().datetime() }),
  z.object({ mode: z.literal('unlimited') }),
]);

// Recording links are pasted, not uploaded through us — Google Drive,
// Bunny CDN, a direct MP4, an "Awesome Screen Recorder" share link, etc.
// — so this only validates it's a well-formed URL, nothing provider-specific.
export const attachRecordingSchema = z.object({
  // z.string().url() alone accepts any syntactically valid URL scheme,
  // including "javascript:" — harmless as stored data, but this value gets
  // rendered straight into an <a href> on both the admin panel and the
  // student/mentor dashboard, so the scheme itself must be constrained to
  // what a link is ever legitimately allowed to be.
  recordingUrl: z
    .string()
    .trim()
    .url()
    .max(2000)
    .refine((url) => /^https?:\/\//i.test(url), { message: 'Recording URL must start with http:// or https://.' }),
});

export const updateBogSettingsSchema = z.object({
  clientId: z.string().trim().max(200).optional(),
  secretKey: z.string().trim().max(500).optional(),
  isLiveMode: z.boolean().optional(),
});
export const mentorProfileSchema = z.object({
  mentorTitle: z.string().trim().max(200).optional(),
  mentorTitleEn: z.string().trim().max(200).optional(),
  // Minor units (tetri) — same convention as Course.originalPrice.
  mentorHourlyRate: z.number().int().min(0).optional(),
  mentorSkills: z.array(z.string().trim().min(1).max(60)).max(20).optional(),
  // Picked from a curated checklist in the admin UI, not a DB enum — same
  // posture as mentorSkills, so this just validates shape/length, not
  // membership in a specific language list.
  mentorLanguages: z.array(z.string().trim().min(1).max(40)).max(15).optional(),
  bio: z.string().trim().max(1000).optional(),
  bioEn: z.string().trim().max(1000).optional(),
  // Admin-only publish gate for the public /mentors directory — see the
  // schema's own comment on User.mentorPublished. Never accepted from any
  // mentor-facing route, only this admin one.
  mentorPublished: z.boolean().optional(),
});
export const mentorAvailabilityRuleSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
  })
  .refine((data) => data.endMinute > data.startMinute, {
    message: 'endMinute must be after startMinute.',
    path: ['endMinute'],
  });
export const mentorAvailabilityExceptionSchema = z
  .object({
    // Date-only (YYYY-MM-DD) — the mentor blocks a calendar day (or part of
    // one, see startMinute/endMinute below), not a specific instant. Parsed
    // as Tbilisi midnight in the route, not here.
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD.'),
    reason: z.string().trim().max(200).optional(),
    // Omit both to block the whole day. Set both to block only that minute
    // range within the day, leaving the rest of it bookable.
    startMinute: z.number().int().min(0).max(1439).optional(),
    endMinute: z.number().int().min(1).max(1440).optional(),
  })
  .refine((data) => (data.startMinute == null) === (data.endMinute == null), {
    message: 'startMinute and endMinute must both be set or both omitted.',
    path: ['endMinute'],
  })
  .refine((data) => data.startMinute == null || data.endMinute! > data.startMinute, {
    message: 'endMinute must be after startMinute.',
    path: ['endMinute'],
  });
export const manualCertificateSchema = z.object({
  studentNameKa: z.string().trim().min(2).max(200),
  studentNameEn: z.string().trim().max(200).optional(),
  studentEmail: z.string().trim().email(),
  courseTitleKa: z.string().trim().min(2).max(300),
  courseTitleEn: z.string().trim().max(300).optional(),
  instructorName: z.string().trim().min(2).max(200),
  // Skills / tools the graduate worked with, printed on page 2 of the certificate.
  skills: z.array(z.string().trim().min(1).max(120)).max(30).optional().default([]),
  // ISO date string — deliberately z.string().datetime() with no minimum, so
  // past dates (retroactive issuance) are always valid.
  issueDate: z.string().datetime(),
  // Language of the PDF (preview and the e-mailed file); Georgian when absent. Any language can be fetched later by code.
  lang: z.enum(CERT_LANGS).optional().default('ka'),
});
