/**
 * AI-led courses (AI teacher agent, weekly knowledge). Student API: Backend routes/courseAgent.ts
 * (/api/course-agent); public status: routes/courses/catalog.ts (/api/courses/:id/agent-status);
 * admin API: routes/admin/adminCourseAgent.ts (/api/admin/course-agent).
 */
import apiClient from './apiClient';

export const AGENT_LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;
export type AgentLocale = (typeof AGENT_LOCALES)[number];

// Language names in their own language, for the explanation-language switcher.
export const LOCALE_NATIVE_NAMES: Record<AgentLocale, string> = {
  ka: 'ქართული', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', uk: 'Українська', tr: 'Türkçe', hy: 'Հայերեն', az: 'Azərbaycanca',
};

const PREF_KEY = 'cdc.courseAgent.explanationLocale';

// The learner's chosen explanation language (defaults to the site language, switchable any time).
export function getPreferredExplanationLocale(fallback: string): AgentLocale {
  const fb = (AGENT_LOCALES as readonly string[]).includes(fallback) ? (fallback as AgentLocale) : 'ka';
  if (typeof window === 'undefined') return fb;
  const saved = window.localStorage.getItem(PREF_KEY);
  return saved && (AGENT_LOCALES as readonly string[]).includes(saved) ? (saved as AgentLocale) : fb;
}
export function setPreferredExplanationLocale(locale: string): void {
  if (typeof window !== 'undefined') window.localStorage.setItem(PREF_KEY, locale);
}

export interface AgentStatus {
  updateIntervalDays: number;
  targetLanguage: string;
  supportedLocales: string[];
  descriptionByLocale: Partial<Record<AgentLocale, string>> | null;
  mentorCourseId: string | null;
  knowledgeVersion: number | null;
  knowledgeItems: number;
  lastUpdatedAt: string | null;
  nextUpdateAt: string | null;
}

export async function getAgentStatus(courseId: string): Promise<AgentStatus | null> {
  return (await apiClient.get<{ data: AgentStatus | null }>(`/courses/${courseId}/agent-status`)).data.data;
}

export async function joinAgentCourse(courseId: string): Promise<{ mentorCourseId: string; targetLanguage: string }> {
  return (await apiClient.post<{ data: { mentorCourseId: string; targetLanguage: string } }>(`/course-agent/${courseId}/join`)).data.data;
}

export async function setSessionLocale(sessionId: string, locale: string): Promise<void> {
  await apiClient.put(`/course-agent/sessions/${sessionId}/locale`, { locale });
}

// ---- Pitch Studio ----

export const PITCH_SECTIONS = ['HOOK', 'PROBLEM_SOLUTION', 'MARKET', 'TRACTION_MODEL', 'ASK', 'FULL'] as const;
export type PitchSection = (typeof PITCH_SECTIONS)[number];

export interface PitchProfile {
  idea?: string; problem?: string; solution?: string; market?: string; traction?: string; businessModel?: string; ask?: string;
  industry?: string; stage?: (typeof STARTUP_STAGES)[number]; fundraisingGoal?: (typeof FUNDRAISING_GOALS)[number];
}
export const STARTUP_STAGES = ['IDEA', 'PRE_SEED', 'SEED', 'GROWTH'] as const;
export const FUNDRAISING_GOALS = ['GRANT', 'ANGEL', 'SEED', 'DEMO_DAY'] as const;
export interface PitchProject {
  id: string; startupName: string; oneLiner: string | null; profile: PitchProfile;
  deckText: string | null; deckFileName: string | null; deckUpdatedAt: string | null;
}

export interface PitchEvaluation {
  scores: { hook: number; clarity: number; evidence: number; specificity: number; language: number };
  overall: number;
  strengths: string[];
  issues: string[];
  improvedText: string;
  languageNotes: string[];
}
export interface PitchDraft {
  id: string;
  section: PitchSection;
  version: number;
  text: string;
  evaluation: PitchEvaluation | null;
  overallScore: number | null;
  explanationLocale: string;
  createdAt: string;
}

export async function getPitchProject(courseId: string): Promise<PitchProject | null> {
  return (await apiClient.get<{ data: PitchProject | null }>(`/course-agent/${courseId}/project`)).data.data;
}
export async function savePitchProject(courseId: string, input: { startupName: string; oneLiner?: string; profile: PitchProfile }): Promise<PitchProject> {
  return (await apiClient.put<{ data: PitchProject }>(`/course-agent/${courseId}/project`, input)).data.data;
}
export async function uploadDeck(courseId: string, file: File): Promise<PitchProject> {
  const form = new FormData();
  form.append('file', file);
  return (await apiClient.post<{ data: PitchProject }>(`/course-agent/${courseId}/deck`, form, { timeout: 120_000 })).data.data;
}
export async function saveDeckText(courseId: string, input: { text?: string; link?: string }): Promise<PitchProject> {
  return (await apiClient.put<{ data: PitchProject }>(`/course-agent/${courseId}/deck`, input, { timeout: 120_000 })).data.data;
}
export async function removeDeck(courseId: string): Promise<PitchProject> {
  return (await apiClient.delete<{ data: PitchProject }>(`/course-agent/${courseId}/deck`)).data.data;
}
export async function evaluatePitchDraft(courseId: string, input: { section: PitchSection; text: string; locale: string }): Promise<PitchDraft> {
  return (await apiClient.post<{ data: PitchDraft }>(`/course-agent/${courseId}/drafts/evaluate`, input, { timeout: 120_000 })).data.data;
}
export async function listPitchDrafts(courseId: string, section?: PitchSection): Promise<PitchDraft[]> {
  return (await apiClient.get<{ data: PitchDraft[] }>(`/course-agent/${courseId}/drafts`, { params: section ? { section } : undefined })).data.data;
}

// ---- Investor Q&A ----

export const INVESTOR_PERSONAS = ['FRIENDLY', 'SKEPTIC', 'VC_PARTNER'] as const;
export type InvestorPersona = (typeof INVESTOR_PERSONAS)[number];

export interface QaTurn {
  id: string;
  position: number;
  question: string;
  answer: string | null;
  score: number | null;
  feedback: { strengths: string[]; weaknesses: string[]; betterAnswer: string; languageNotes: string[] } | null;
}
export interface QaSession {
  id: string;
  persona: InvestorPersona;
  maxTurns: number;
  status: 'IN_PROGRESS' | 'COMPLETED';
  score: number | null;
  report: { summary: string; strengths: string[]; weaknesses: string[]; phrasesToUse: string[]; nextSteps: string[] } | null;
  turns: QaTurn[];
}
export interface QaSessionSummary { id: string; persona: InvestorPersona; status: string; score: number | null; maxTurns: number; createdAt: string }

export async function startQa(courseId: string, input: { persona: InvestorPersona; locale: string; maxTurns?: number }): Promise<QaSession> {
  return (await apiClient.post<{ data: QaSession }>(`/course-agent/${courseId}/qa`, input, { timeout: 120_000 })).data.data;
}
export async function answerQa(sessionId: string, answer: string): Promise<QaSession> {
  return (await apiClient.post<{ data: QaSession }>(`/course-agent/qa/${sessionId}/answer`, { answer }, { timeout: 120_000 })).data.data;
}
export async function listQa(courseId: string): Promise<QaSessionSummary[]> {
  return (await apiClient.get<{ data: QaSessionSummary[] }>(`/course-agent/${courseId}/qa`)).data.data;
}

// ---- Admin ----

export interface AdminAgentConfig {
  courseId: string;
  mentorCourseId: string | null;
  targetLanguage: string;
  topic: string;
  autoUpdateEnabled: boolean;
  autoPublish: boolean;
  updateIntervalDays: number;
  lastKnowledgeUpdateAt: string | null;
  nextKnowledgeUpdateAt: string | null;
  activeKnowledgeVersionId: string | null;
  maxCostUsdPerRun: number;
  minValidRatio: number;
  /** Human review cycle: when an admin last decided on a proposal, when the next review is due. */
  lastReviewedAt: string | null;
  nextReviewDueAt: string | null;
  officialSourcesOnly: boolean;
  newsWindowDays: number | null;
  lessonPassScore: number | null;
  descriptionByLocale: Partial<Record<AgentLocale, string>> | null;
}
export interface AdminKnowledgeSource { id: string; url: string; label: string; kind: 'RSS' | 'PAGE'; active: boolean; lastFetchedAt: string | null; lastError: string | null }
export interface AdminKnowledgeVersion {
  id: string; version: number; status: 'DRAFT' | 'PUBLISHED' | 'REJECTED' | 'SUPERSEDED' | 'ROLLED_BACK'; generatedBy: string;
  summary: string | null; diff: { added: string[]; updated: string[]; expired: string[]; unchanged: number } | null;
  validationReport: { total: number; kept: number; validRatio: number; dropped: { stableKey: string; reason: string }[]; sourcesFetched: string[] } | null;
  costUsd: number; publishedAt: string | null; rejectedReason: string | null; createdAt: string; _count: { items: number };
}
export interface AdminKnowledgeRun { id: string; trigger: string; status: string; error: string | null; costUsd: number; startedAt: string; finishedAt: string | null }
export interface AdminAgentOverview { config: AdminAgentConfig | null; sources: AdminKnowledgeSource[]; versions: AdminKnowledgeVersion[]; runs: AdminKnowledgeRun[] }
export interface AdminKnowledgeItem { id: string; kind: string; stableKey: string; payload: { title: string; summary: string }; sourceUrl: string | null; asOfDate: string | null; verified: boolean }

const ADMIN = '/admin/course-agent';

export async function getAgentOverview(courseId: string): Promise<AdminAgentOverview> {
  return (await apiClient.get<{ data: AdminAgentOverview }>(`${ADMIN}/${courseId}`)).data.data;
}
export async function saveAgentConfig(courseId: string, input: Record<string, unknown>): Promise<AdminAgentConfig> {
  return (await apiClient.put<{ data: AdminAgentConfig }>(`${ADMIN}/${courseId}/config`, input)).data.data;
}
export async function addKnowledgeSource(courseId: string, input: { url: string; label: string; kind: 'RSS' | 'PAGE' }): Promise<void> {
  await apiClient.post(`${ADMIN}/${courseId}/sources`, input);
}
export async function removeKnowledgeSource(courseId: string, sourceId: string): Promise<void> {
  await apiClient.delete(`${ADMIN}/${courseId}/sources/${sourceId}`);
}
export async function refreshKnowledge(courseId: string): Promise<{ status: string; versionId?: string; reason?: string }> {
  return (await apiClient.post<{ data: { status: string; versionId?: string; reason?: string } }>(`${ADMIN}/${courseId}/refresh`, undefined, { timeout: 300_000 })).data.data;
}
export async function getKnowledgeVersion(versionId: string): Promise<{ id: string; items: AdminKnowledgeItem[] }> {
  return (await apiClient.get<{ data: { id: string; items: AdminKnowledgeItem[] } }>(`${ADMIN}/versions/${versionId}`)).data.data;
}
export async function publishKnowledgeVersion(versionId: string): Promise<void> {
  await apiClient.post(`${ADMIN}/versions/${versionId}/publish`);
}
export async function rejectKnowledgeVersion(versionId: string, reason: string): Promise<void> {
  await apiClient.post(`${ADMIN}/versions/${versionId}/reject`, { reason });
}
export async function rollbackKnowledgeVersion(versionId: string): Promise<void> {
  await apiClient.post(`${ADMIN}/versions/${versionId}/rollback`);
}

// ---- Admin: pending course updates (human-in-the-loop review) ----

export interface ReviewItemText { title: string; summary: string; details?: string; quote?: string }
export interface PendingUpdate { versionId: string; version: number; courseId: string; courseTitle: string; createdAt: string; generatedBy: string; counts: { added: number; updated: number; expired: number }; overdue: boolean }
export interface DueReview { courseId: string; courseTitle: string; nextReviewDueAt: string }
export interface ReviewChange {
  stableKey: string; kind: string; change: 'ADDED' | 'UPDATED' | 'EXPIRED';
  before: ReviewItemText | null; after: ReviewItemText | null; proposed: ReviewItemText | null;
  sourceUrl: string | null; asOfDate: string | null; verified: boolean; edited: boolean;
}
export interface ReviewView {
  version: { id: string; version: number; status: string; createdAt: string; generatedBy: string; summary: string | null };
  course: { id: string; title: string };
  baseline: { id: string; version: number } | null;
  changes: ReviewChange[]; unchanged: number; sources: string[];
  review: { lastReviewedAt: string | null; nextReviewDueAt: string | null; overdue: boolean };
}

export async function getPendingUpdates(): Promise<{ pending: PendingUpdate[]; due: DueReview[] }> {
  return (await apiClient.get<{ data: { pending: PendingUpdate[]; due: DueReview[] } }>(`${ADMIN}/pending-updates`)).data.data;
}
export async function getReviewView(versionId: string): Promise<ReviewView> {
  return (await apiClient.get<{ data: ReviewView }>(`${ADMIN}/versions/${versionId}/review`)).data.data;
}
export async function editKnowledgeItem(versionId: string, stableKey: string, patch: { title?: string; summary?: string; details?: string | null }): Promise<void> {
  await apiClient.patch(`${ADMIN}/versions/${versionId}/items/${encodeURIComponent(stableKey)}`, patch);
}
