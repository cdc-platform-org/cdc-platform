import { partialUpdate } from './partialUpdate';
import { z } from 'zod';
import { isDigitalToolKey } from '../config/digitalTools';
import { MAX_LESSON_MINUTES } from '../services/learning/lessonDuration';

// AI tools this course includes for its enrolled, unfinished students
// (Course.aiToolKeys — see services/learning/collegeAiAccessService.ts).
// Keys that are no longer Digital Tools (e.g. the now-free smart-reader) are
// dropped rather than rejected, so an old course still saves.
const aiToolKeysField = z.array(z.string().max(60)).max(20)
  .transform(keys => Array.from(new Set(keys.filter(isDigitalToolKey)))).optional();

export const lessonSchema = z.object({
  title: z.string().min(3).max(200),
  content: z.string().min(10),
  durationMinutes: z.number().min(1),
  resources: z.array(z.string().url()).optional()
});

// Course image link (thumbnail / cover): a managed upload path or an http(s) URL; '' means "remove the image".
// Anything else (javascript:, data:) is rejected so a pasted link can never become a script URL.
const courseImageUrlField = z.string().trim().max(2000)
  .refine((v) => v === '' || /^https?:\/\//i.test(v) || v.startsWith('/'), { message: 'Image link must start with http(s):// or /' })
  .optional();

// '' from the admin form clears the field, so it is stored as null; an omitted field stays untouched.
const blankToNull = (v: string | null | undefined) => (v === '' ? null : v);

// A mentor CV opens in the visitor's browser, so only a complete http(s) address passes (no javascript:, data: or bare host).
function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    return !!new URL(value).hostname;
  } catch {
    return false;
  }
}

// Mentor CV link + experience summary behind the "CV / Experience" button of a live workshop's mentor card.
const courseMentorCvFields = {
  mentorCvUrl: z.string().trim().max(2000)
    .refine((v) => v === '' || isHttpUrl(v), { message: 'Mentor CV link must be a full http(s):// address' })
    .nullable().optional().transform(blankToNull),
  mentorExperience: z.string().trim().max(5000).nullable().optional().transform(blankToNull),
  mentorExperienceEn: z.string().trim().max(5000).nullable().optional().transform(blankToNull),
};

const coursePricingFields = {
  originalPrice: z.number().int().min(0),
  isOnSale: z.boolean().optional().default(false),
  discountPercent: z.number().int().min(1).max(90).optional().nullable(),
  // Accepts an ISO string from the admin form's <input type="datetime-local">.
  discountEndDate: z.string().datetime().optional().nullable().or(z.literal('')),
  // Optional override shown on the sale badge instead of the computed
  // "-{discountPercent}%" text — see Course.discountBadgeText's schema
  // comment.
  discountBadgeText: z.string().trim().max(40).optional().nullable().or(z.literal('')),
};

// How the course is delivered + its Focus Guard setting (Course.deliveryMode / proctoring*). All optional: leaving
// them out keeps the live-workshop behaviour every existing course has. An AI_AGENT_COURSE always has unlimited
// seats - routes/courses/shared.ts withDeliveryModeRules() clears maxCapacity for it.
const courseDeliveryFields = {
  deliveryMode: z.enum(['LIVE_WORKSHOP', 'AI_AGENT_COURSE']).optional(),
  proctoringEnabled: z.boolean().optional(),
  proctoringMaxWarnings: z.number().int().min(1).max(10).optional(),
};

export const courseCreateSchema = z
  .object({
    title: z.string().min(3).max(200),
    titleEn: z.string().trim().max(200).optional(),
    description: z.string().min(20),
    // No min() — same leniency as titleEn above (a blank optional field
    // submits as an empty string from the admin form, not `undefined`, so a
    // min() here would reject "just leave it empty" rather than treat it as
    // unset).
    descriptionEn: z.string().trim().optional(),
    category: z.string().min(2).max(100),
    lessons: z.array(lessonSchema).min(1),
    // Admin-authored courses only (see Course.instructorId's schema comment)
    // — an admin can move status freely, including straight to PUBLISHED,
    // bypassing the Mentor Course QA review pipeline entirely. Instructor
    // Studio (routes/instructorCourses.ts) courses never accept `status`
    // through this field — they progress only via submit-for-review /
    // admin-moderation actions.
    status: z.enum(['DRAFT', 'PENDING_REVIEW', 'NEEDS_REVISION', 'APPROVED', 'PUBLISHED', 'REJECTED', 'ARCHIVED']).optional().default('DRAFT'),
    mentorName: z.string().trim().max(200).optional(),
    mentorTitle: z.string().trim().max(200).optional(),
    thumbnailUrl: courseImageUrlField,
    coverImageUrl: courseImageUrlField,
    thumbnailUrlEn: courseImageUrlField,
    coverImageUrlEn: courseImageUrlField,
    introVideoUrl: z.string().trim().max(2000).optional(),
    mentorAvatarUrl: z.string().trim().max(2000).optional(),
    ...courseMentorCvFields,
    language: z.enum(['GEORGIAN', 'ENGLISH', 'BOTH']).optional(),
    teachingLanguages: z.array(z.enum(['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'])).max(9).optional(),
    learnTools: z.array(z.enum(['auto', 'design', 'code'])).max(3).optional(),
    // Freelancer skills this course teaches (src/data/freelancerSkills.ts
    // values or free text) — auto-verifies each on a student's profile the
    // moment they earn this course's certificate, see routes/courses's
    // autoVerifySkillsForCourse().
    skillsTaught: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    aiToolKeys: aiToolKeysField,
    // Omit/null = unlimited seats — see Course.maxCapacity's schema comment.
    maxCapacity: z.number().int().min(1).optional().nullable(),
    ...courseDeliveryFields,
    ...coursePricingFields,
  })
  .refine((data) => !data.isOnSale || !!data.discountPercent, {
    message: 'discountPercent is required when isOnSale is true.',
    path: ['discountPercent'],
  });

export const courseUpdateSchema = z
  .object({
    title: z.string().min(3).max(200).optional(),
    titleEn: z.string().trim().max(200).optional(),
    description: z.string().min(20).optional(),
    descriptionEn: z.string().trim().optional(),
    category: z.string().min(2).max(100).optional(),
    lessons: z.array(lessonSchema).min(1).optional(),
    status: z.enum(['DRAFT', 'PENDING_REVIEW', 'NEEDS_REVISION', 'APPROVED', 'PUBLISHED', 'REJECTED', 'ARCHIVED']).optional(),
    mentorName: z.string().trim().max(200).optional(),
    mentorTitle: z.string().trim().max(200).optional(),
    thumbnailUrl: courseImageUrlField,
    coverImageUrl: courseImageUrlField,
    thumbnailUrlEn: courseImageUrlField,
    coverImageUrlEn: courseImageUrlField,
    introVideoUrl: z.string().trim().max(2000).optional(),
    mentorAvatarUrl: z.string().trim().max(2000).optional(),
    ...courseMentorCvFields,
    language: z.enum(['GEORGIAN', 'ENGLISH', 'BOTH']).optional(),
    teachingLanguages: z.array(z.enum(['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'])).max(9).optional(),
    learnTools: z.array(z.enum(['auto', 'design', 'code'])).max(3).optional(),
    skillsTaught: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
    aiToolKeys: aiToolKeysField,
    maxCapacity: z.number().int().min(1).optional().nullable(),
    ...courseDeliveryFields,
    ...coursePricingFields,
    originalPrice: coursePricingFields.originalPrice.optional(),
    isOnSale: z.boolean().optional(),
  })
  .refine((data) => !data.isOnSale || !!data.discountPercent, {
    message: 'discountPercent is required when isOnSale is true.',
    path: ['discountPercent'],
  });

// --- LMS curriculum (relational) ---

export const sectionCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  titleEn: z.string().trim().max(200).optional().nullable(),
  order: z.number().int().min(0),
});

export const sectionUpdateSchema = partialUpdate(sectionCreateSchema);

export const lessonCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  titleEn: z.string().trim().max(200).optional().nullable(),
  // Set by hand in the course editors; a real AI video render overwrites it (services/learning/lessonDuration.ts).
  durationSeconds: z.number().int().min(0).max(MAX_LESSON_MINUTES * 60).optional().default(0),
  resources: z.array(z.string().trim().max(2000)).optional().default([]),
  order: z.number().int().min(0),
  isFreePreview: z.boolean().optional().default(false),
  assignmentPrompt: z.string().trim().max(5000).optional().nullable(),
  assignmentPromptEn: z.string().trim().max(5000).optional().nullable(),
});

export const lessonUpdateSchema = partialUpdate(lessonCreateSchema).extend({
  // Manual fallback for when direct-upload-to-Bunny fails/isn't configured
  // — accepts either a raw Bunny Stream video GUID or a full embed URL
  // (the URL is parsed down to just the ID before saving, see routes/courses/).
  bunnyVideoId: z.string().trim().max(500).optional().nullable(),
  // Only ever AI-generated before now (services/subtitleService.ts) — an
  // admin editing/polishing the generated notes is a plain field update,
  // same as any other lesson field on this route. Deliberately no length
  // cap matching a specific AI output size; a hand-edited conspectus can
  // reasonably run longer than the source transcript-derived one.
  conspectusKa: z.string().trim().max(20000).optional().nullable(),
  conspectusEn: z.string().trim().max(20000).optional().nullable(),
  conspectusRu: z.string().trim().max(20000).optional().nullable(),
});

export const lessonProgressUpdateSchema = z.object({
  completed: z.boolean(),
});

// --- Course discussion (per-course Q&A on /learn) ---

export const courseDiscussionPostCreateSchema = z.object({
  content: z.string().trim().min(2).max(4000),
  // One level of replies only — a reply's own parentId, if it had one,
  // would make this a nested thread rather than the flat "question + its
  // answers" shape this feature is meant to be. Enforced in the route
  // handler (which loads the parent), not expressible in the schema alone.
  parentId: z.string().uuid().optional(),
});

// --- Homework assignments ---

export const submitAssignmentSchema = z
  .object({
    fileUrl: z.string().url().optional(),
    linkUrl: z.string().url().optional(),
    comment: z.string().trim().max(3000).optional(),
  })
  .refine((data) => !!data.fileUrl || !!data.linkUrl, {
    message: 'Provide a file or a link.',
    path: ['fileUrl'],
  });

export const gradeAssignmentSchema = z.object({
  status: z.enum(['APPROVED', 'NEEDS_REVISION']),
  feedback: z.string().trim().max(3000).optional().nullable(),
});

// --- AI Exam & Certification Gate ---

export const examSettingsSchema = z.object({
  passingScore: z.number().int().min(1).max(100).optional().default(95),
  cooldownHours: z.number().int().min(0).max(24 * 30).optional().default(24),
  questionCount: z.number().int().min(3).max(30).optional().default(10),
  aiPromptContext: z.string().trim().max(2000).optional().nullable(),
});

export const examSubmitSchema = z.object({
  sessionToken: z.string().min(1),
  // questionId -> selected option letter.
  answers: z.record(z.string(), z.enum(['A', 'B', 'C', 'D'])),
});
