/**
 * Decides, as pure code, what "re-voice the old videos" does for a set of lessons: which lesson/language gets which kind of job, and how many
 * may start now. Nothing here calls an AI or touches the database, so the safety limits are testable. The jobs themselves are started by
 * routes/courses/generationAdmin.ts through videoTutorials/lessonInteractive.ts.
 *  - 'addVoice': the video has its lesson plan stored -> the same plan is voiced again (cheap: no text model, speech comes from the cache when it can).
 *  - 'rebuild':  an old video without a plan -> the lesson is drafted again under the current 15-20 minute rules and replaces the old video.
 */
import type { NarrationVoiceId } from '../ai/geminiTtsVoices';
import type { TutorialLanguage } from './plan';

/** At most this many jobs are started by one admin click; the server renders one video at a time, so a small batch is also a short wait. */
export const REVOICE_MAX_PER_REQUEST = 5;
/** Running + waiting video jobs the server accepts before it refuses more (the queue is in memory and ffmpeg is heavy). */
export const REVOICE_MAX_QUEUED = 8;

export type RevoiceKind = 'addVoice' | 'rebuild';
export interface RevoiceCandidate { lessonId: string; title: string; language: TutorialLanguage; video: { voice?: string; hasPlan: boolean; voices: string[] } }
export interface RevoiceAction { lessonId: string; title: string; language: TutorialLanguage; kind: RevoiceKind }
export type SkipReason = 'already-in-voice' | 'busy';
export interface RevoicePlan { actions: RevoiceAction[]; skipped: { lessonId: string; language: TutorialLanguage; reason: SkipReason }[]; remaining: number; limit: number }

/** `busy(lessonId, language, kind)`: a job for it is already running. `activeJobs`: jobs running now across the server. */
export function planRevoice(candidates: RevoiceCandidate[], voice: NarrationVoiceId, opts: { limit?: number; activeJobs: number; busy: (c: RevoiceCandidate, kind: RevoiceKind) => boolean }): RevoicePlan {
  const limit = Math.max(0, Math.min(opts.limit ?? REVOICE_MAX_PER_REQUEST, REVOICE_MAX_PER_REQUEST, REVOICE_MAX_QUEUED - opts.activeJobs));
  const todo: RevoiceAction[] = [];
  const skipped: RevoicePlan['skipped'] = [];
  for (const c of candidates) {
    if (c.video.voice === voice || c.video.voices.includes(voice)) { skipped.push({ lessonId: c.lessonId, language: c.language, reason: 'already-in-voice' }); continue; }
    const kind: RevoiceKind = c.video.hasPlan ? 'addVoice' : 'rebuild';
    if (opts.busy(c, kind)) { skipped.push({ lessonId: c.lessonId, language: c.language, reason: 'busy' }); continue; }
    todo.push({ lessonId: c.lessonId, title: c.title, language: c.language, kind });
  }
  // Cheap jobs first: the ones that only voice a stored plan again go before the ones that draft a whole lesson with the text model.
  todo.sort((a, b) => Number(a.kind === 'rebuild') - Number(b.kind === 'rebuild'));
  return { actions: todo.slice(0, limit), skipped, remaining: Math.max(0, todo.length - limit), limit };
}
