/**
 * Config for the CDC Office Tutor help chat (/api/office-tutor, browser extension in /extension).
 * OFF unless OFFICE_TUTOR_CHAT_ENABLED=true — the route answers 503 'disabled' otherwise.
 * Read at call time (not at import) so tests and a restart-free env change both see the current value.
 * Route: routes/officeTutor.ts; logic: services/officeTutor/.
 */

export function isOfficeTutorChatEnabled(): boolean {
  return (process.env.OFFICE_TUTOR_CHAT_ENABLED || '').trim().toLowerCase() === 'true';
}

/** Free model answers per user per UTC day (cached answers do not count). */
export function officeTutorDailyFreeLimit(): number {
  const n = Number.parseInt(process.env.OFFICE_TUTOR_DAILY_FREE_LIMIT || '', 10);
  return Number.isFinite(n) && n >= 0 ? n : 20;
}

/** Same gpt-4o-mini deployment the course mentor uses (services/courseMentorAgent/mentorModels.ts). */
export function officeTutorDeployment(): string {
  return (process.env.AZURE_OPENAI_MINI_DEPLOYMENT || 'gpt-4o-mini').trim();
}

export const OFFICE_TUTOR_LIMITS = {
  maxOutputTokens: 700,
  cacheEntries: 500,
  cacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  maxShowMeSteps: 8,
};
