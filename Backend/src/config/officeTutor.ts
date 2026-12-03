/**
 * Config for the CDC Office Tutor help chat (/api/office-tutor, browser extension in /extension).
 * Two switches must BOTH be on for the chat to answer: the env gate OFFICE_TUTOR_CHAT_ENABLED=true
 * (deploy-level kill switch) and the admin switch in OfficeTutorSettings (services/officeTutor/settings.ts).
 * Env values are read at call time so tests and a restart-free env change both see the current value.
 */
import { AZURE_OPENAI_DEPLOYMENT_NAME } from '../utils/env';

export function isOfficeTutorEnvEnabled(): boolean {
  return (process.env.OFFICE_TUTOR_CHAT_ENABLED || '').trim().toLowerCase() === 'true';
}

/** Same gpt-4o-mini deployment the course mentor uses (services/courseMentorAgent/mentorModels.ts). */
export function officeTutorMiniDeployment(): string {
  return (process.env.AZURE_OPENAI_MINI_DEPLOYMENT || 'gpt-4o-mini').trim();
}

/** The main (gpt-4o class) deployment; empty = not configured, so everything stays on mini. */
export function officeTutorMainDeployment(): string {
  return AZURE_OPENAI_DEPLOYMENT_NAME;
}

export const OFFICE_TUTOR_LIMITS = {
  maxOutputTokens: 700,
  cacheEntries: 500,
  cacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxShowMeSteps: 8,
  /** Knowledge chunks put into one prompt. */
  topK: 4,
  /** Token-overlap a question needs with a curated question to be answered by it. */
  curatedMinSimilarity: 0.6,
  /** Default when no settings row exists yet. */
  defaultDailyFreeLimit: 20,
};
