/**
 * Aia language teacher — per-user daily limits and avatar session timing, in
 * ONE object. Change a number here and every endpoint (liveAvatar.ts,
 * languageTeacher.ts) and the UI usage bar follow; nothing else hard-codes them.
 *
 * "Day" = calendar day in Asia/Tbilisi (see services/liveAvatar/usageCost.ts).
 * Defaults are a cautious closed-test starting point, to be tuned with real
 * invoices (see pricing.ts).
 */
export interface LanguageTeacherLimits {
  /** Simli live-video minutes per user per day. */
  dailyVideoMinutes: number;
  /** Azure TTS characters per user per day (all languages, normal + slow). */
  dailyTtsChars: number;
  /** Practice rounds per user per day (exercise generated / dialogue turn / writing graded). */
  dailyPracticeRounds: number;
  /** Hard ceiling on the SUM of LLM + speech + video cost per user per day, in USD. */
  maxDailyCostUsdPerUser: number;
  /** Simli session hangs up after this much silence (the avatar then shows a "paused" hint). */
  videoIdleSeconds: number;
  /**
   * Hard ceiling for one Simli session (= the maxSessionLength of its token), whatever the activity. Kept well
   * below the daily minutes: the unused part of a token stays reserved until the provider would have cut it off
   * (services/liveAvatar/videoSessions.ts), so a short token keeps that reservation small for honest users.
   */
  videoMaxSessionSeconds: number;
  /** Browser heartbeat interval while a video session is open. */
  videoHeartbeatSeconds: number;
  /** Longest voice clip accepted by /stt (Azure short-audio REST limit is 60 s). */
  sttMaxClipSeconds: number;
  /** Characters of one TTS request (one utterance, not a whole narration). */
  maxSpeechCharsPerRequest: number;
}

export const LANGUAGE_TEACHER_LIMITS: LanguageTeacherLimits = {
  dailyVideoMinutes: 10,
  dailyTtsChars: 20_000,
  dailyPracticeRounds: 40,
  maxDailyCostUsdPerUser: 1.5,
  videoIdleSeconds: 75,
  videoMaxSessionSeconds: 180,
  videoHeartbeatSeconds: 15,
  sttMaxClipSeconds: 30,
  maxSpeechCharsPerRequest: 1500,
};
