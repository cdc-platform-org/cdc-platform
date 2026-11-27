/**
 * Zod request schemas for the Aia routes (routes/languageTeacher.ts and the
 * speech/session parts of routes/liveAvatar.ts). Language codes are checked
 * against the registry in config/languageTeacher/languages.ts, so a new target
 * language is accepted the moment it is added there.
 */
import { z } from 'zod';
import {
  CEFR_LEVELS,
  LANGUAGE_TEACHER_LIMITS,
  SKILLS,
  SOURCE_LANGUAGE_CODES,
  SPEECH_LANGUAGE_CODES,
  SkillId,
  TARGET_LANGUAGE_CODES,
} from '../config/languageTeacher';
import { VIDEO_END_REASONS, VideoEndReason } from '../services/liveAvatar/videoSessions';

const oneOf = (codes: readonly string[]) => z.string().refine((c) => codes.includes(c), { message: 'Unsupported language' });

export const sourceLanguageSchema = oneOf(SOURCE_LANGUAGE_CODES);
export const targetLanguageSchema = oneOf(TARGET_LANGUAGE_CODES);
export const speechLanguageSchema = oneOf(SPEECH_LANGUAGE_CODES);

export const startAttemptSchema = z.object({
  skill: z.enum(SKILLS as unknown as [SkillId, ...SkillId[]]),
  sourceLanguage: sourceLanguageSchema,
  targetLanguage: targetLanguageSchema,
  level: z.enum(CEFR_LEVELS).default('A2'),
  topic: z.string().trim().max(80).optional(),
});

export const dialogueSchema = z
  .object({
    message: z.string().trim().min(1).max(500).optional(),
    // "I did not understand" — Aia explains her last line in the learner's own language.
    needsHelp: z.boolean().default(false),
    viaSpeech: z.boolean().default(false),
  })
  .refine((d) => d.message !== undefined || d.needsHelp, { message: 'Provide a message or needsHelp' });

export const submitSchema = z.object({
  answers: z.record(z.string().regex(/^\d$/), z.enum(['A', 'B', 'C', 'D'])).optional(),
  text: z.string().trim().min(1).max(2500).optional(),
});

export const progressQuerySchema = z.object({
  sourceLanguage: sourceLanguageSchema.optional(),
  targetLanguage: targetLanguageSchema.optional(),
});

export const attemptIdSchema = z.string().uuid();

export const demoScriptQuerySchema = z.object({ lang: sourceLanguageSchema.default('ka') });

export const demoAskSchema = z.object({
  question: z.string().trim().min(1).max(400),
  // The browser keeps the short conversation; the server only uses the last few lines as (fenced) context.
  history: z.array(z.object({ role: z.enum(['aia', 'guest']), text: z.string().trim().min(1).max(900) })).max(8).default([]),
  sourceLanguage: sourceLanguageSchema.default('ka'),
  targetLanguage: targetLanguageSchema.default('en'),
  // One-shot quick switch: answer THIS question in that language, the next one is back in the explanation language.
  replyLanguage: speechLanguageSchema.optional(),
  // Light, kind humour in the answers (on by default; a presenter can switch it off).
  humor: z.boolean().default(true),
});

export const speechSchema = z.object({
  text: z.string().trim().min(1).max(LANGUAGE_TEACHER_LIMITS.maxSpeechCharsPerRequest),
  lang: speechLanguageSchema.default('ka'),
  speed: z.enum(['normal', 'slow']).default('normal'),
});

export const sttQuerySchema = z.object({ lang: speechLanguageSchema });

export const endSessionSchema = z.object({
  reason: z.enum(VIDEO_END_REASONS as unknown as [VideoEndReason, ...VideoEndReason[]]).default('user'),
});
