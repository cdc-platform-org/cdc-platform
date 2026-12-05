import { z } from 'zod';
import { UPDATE_LOCALES } from '../services/updateNotifications/locales';

export const registerSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  // Now collected on the single unified registration form (see
  // register.tsx) — optional since a few call sites (Google/social sign-up)
  // still don't have one to send. Same min(4) floor as this codebase's other
  // phone-collecting forms (e.g. liveTrainingSchemas.ts's registration lead).
  phone: z.string().trim().min(4).max(50).optional(),
  // Public registration only ever grants Student or Client — Mentor and
  // SuperAdmin have no self-serve path (Mentor has no registration flow at
  // all yet; SuperAdmin only via the seed script or an existing SUPER_ADMIN's POST /api/admin/team).
  // register.tsx's own multi-step role picker was removed (every organic
  // signup now defaults to Student) — 'Client' is still reachable, just
  // only via the one deliberate internal deep-link (tools.tsx's Business AI
  // Tools trial CTA, ?intent=EMPLOYER), never a general public choice.
  role: z.enum(['Student', 'Client']).optional().default('Student'),
  // Which onboarding path led here — purely descriptive (see PrimaryIntent's
  // schema comment), doesn't affect `role` validation/derivation above.
  primaryIntent: z.enum(['TALENT', 'EMPLOYER']).optional(),
  // AUDIT NOTE (removed): freelancerSkills used to be collected here for a
  // Freelancer sub-role signup — register.tsx's stepper (and the Freelancer
  // sub-choice specifically) was removed; skills are still fully editable
  // after signup on /dashboard/settings (PUT /me's freelancerSkills), so
  // nothing is lost, just no longer front-loaded onto the signup form.
  // Server-side re-check, not just a UI-disabled-submit-button gate — the
  // frontend checkbox is required to submit, but this must still reject a
  // direct API call that skips it. z.literal(true) rejects false/missing.
  acceptedTerms: z.literal(true, { errorMap: () => ({ message: 'You must accept the Terms & Conditions to register.' }) }),
  // Optional, unchecked-by-default consent to e-mail news about new courses and platform updates. Absent = false.
  // Separate from acceptedTerms on purpose: the terms are required, this is a free choice.
  emailUpdatesOptIn: z.boolean().optional().default(false),
  // Site language the visitor registered in; the update e-mails are written in it (see updateNotifications/locales.ts).
  locale: z.enum(UPDATE_LOCALES).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

// Requires ONE of: the user's current password, or the literal text "DELETE"
// — matches the two confirmation methods offered in the frontend modal.
export const deleteAccountSchema = z
  .object({
    password: z.string().min(1).optional(),
    confirmText: z.string().optional(),
  })
  .refine((data) => !!data.password || data.confirmText === 'DELETE', {
    message: 'Provide your current password or type DELETE to confirm.',
  });

export const verifyEmailSchema = z.object({
  token: z.string().min(1),
});

export const googleAuthSchema = z.object({
  idToken: z.string().min(1),
  // Only used when this Google identity is creating a brand-new account —
  // ignored (existing role kept) if the account already exists.
  role: z.enum(['Student', 'Client']).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
  // Which language to render the reset email in — sent by the frontend
  // based on the current site locale (see services/emailService.ts).
  lang: z.enum(['ka', 'en']).optional(),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(128),
});

// Legal identity fields, self-reported under /dashboard/settings — used
// wherever the person's real name/bank details matter (certificates,
// payout requests), separate from the display `name`.
export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  bio: z.string().trim().max(300).optional().nullable(),
  legalFirstNameKa: z.string().trim().max(100).optional().nullable(),
  legalLastNameKa: z.string().trim().max(100).optional().nullable(),
  legalFirstNameEn: z.string().trim().max(100).optional().nullable(),
  legalLastNameEn: z.string().trim().max(100).optional().nullable(),
  nationalId: z.string().trim().max(50).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  payoutIban: z
    .union([z.string().trim().toUpperCase().regex(/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/, 'Enter a valid IBAN.'), z.literal('')])
    .optional()
    .nullable(),
  // Only actually required when changing payoutIban from an anomalous
  // session (see routes/auth's step-up gate) — optional here since the
  // vast majority of profile updates never touch payoutIban at all and
  // must not be forced to carry a password.
  currentPassword: z.string().optional(),
  // Business/employer profile — only meaningful for role Client, but not
  // schema-restricted to it (same posture as the legal-identity fields).
  companyName: z.string().trim().max(200).optional().nullable(),
  industry: z.string().trim().max(100).optional().nullable(),
  // Scheme restricted to http(s) — this gets rendered as a clickable link
  // on the company's public-facing surfaces, so a javascript:/data: URI
  // must never be storable here.
  websiteUrl: z
    .union([
      z.string().trim().url('Enter a valid URL.').regex(/^https?:\/\//, 'Website URL must start with http:// or https://'),
      z.literal(''),
    ])
    .optional()
    .nullable(),
  companyDescription: z.string().trim().max(2000).optional().nullable(),
  // Digits only (spaces/dashes stripped by the frontend before submit) —
  // compared against the AI-parsed KYC document's identification code for
  // auto-verification, see services/businessKycService.ts.
  taxId: z.string().trim().max(30).optional().nullable(),
  // Freelancer's self-declared skills — curated src/data/freelancerSkills.ts
  // values and/or free-typed "Other" entries, both stored the same way (see
  // routes/skillTests.ts for the AI test that turns a declared skill into a
  // VerifiedSkill badge). Capped generously, not tied to role — same posture
  // as the business fields above.
  freelancerSkills: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  // Purely which dashboard quick-links are highlighted first (see
  // pages/dashboard.tsx's DashboardUnlockCards) — never gates capabilities,
  // so re-editable any time under /dashboard/settings unlike the one-time
  // pick at registration (routes/auth's /register).
  primaryIntent: z.enum(['TALENT', 'EMPLOYER']).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});