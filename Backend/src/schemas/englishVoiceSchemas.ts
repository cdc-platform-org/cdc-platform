/**
 * Request bodies of /api/english-voice (routes/englishVoice.ts). The browser sends only the lesson id and the conversation TEXT
 * (speech is recognised and spoken in the browser); the lesson's topic, the mode and the role are read on the server.
 */
import { z } from 'zod';
import { MAX_ROLEPLAY_REPLICAS } from '../services/englishVoice/scenario';

export const LINE_MAX = 600;
/** The learner's startup brief (idea, customer, goal, a short excerpt of a file): the browser compresses it; the server enforces the cap. */
export const STARTUP_MAX = 900;
const SITE_LOCALES = ['ka', 'en', 'de', 'fr', 'es', 'tr', 'az', 'hy', 'uk'] as const;

export const voiceSourceSchema = z.object({ kind: z.enum(['PERSONAL', 'COURSE']), lessonId: z.string().uuid() }).strict();

const startup = z.string().transform((v) => v.replace(/\s+/g, ' ').trim()).pipe(z.string().max(STARTUP_MAX)).optional();

export const startPracticeSchema = z.object({ source: voiceSourceSchema, startup }).strict();

const line = z.string().transform((s) => s.replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(LINE_MAX));

export const roleplayTurnSchema = z
  .object({
    source: voiceSourceSchema,
    history: z.array(z.object({ role: z.enum(['agent', 'learner']), text: line }).strict()).max(MAX_ROLEPLAY_REPLICAS),
    /** null = start the roleplay (the agent's opening question). */
    text: line.nullable(),
    locale: z.enum(SITE_LOCALES).default('ka'),
    startup,
  })
  .strict();
