/**
 * API client for the Course Mentor weak-points & mastery loop — Backend routes/courseMentorLearn.ts
 * (/api/course-mentor/learn: /courses/:id/mastery, /courses/:id/mastery/:masteryId/practice, /tasks/:id/attempts),
 * services/courseMentorAgent/reinforcementService.ts + remedialService.ts. Kept apart from courseMentorService.ts (already large).
 * UI: src/components/tools/courseMentor/learn/reinforcement/.
 */
import apiClient from './apiClient';
import type { MasteryStatus, RemedialRound } from './courseMentorService';

const LEARN = '/course-mentor/learn';

export interface MasteryTopic {
  id: string;
  topic: string;
  status: MasteryStatus;
  // Ever under the bar: only these are "improvement" stories (the rest are strengths).
  everWeak: boolean;
  attempts: number;
  failures: number;
  firstScore: number | null;
  currentScore: number | null;
  bestScore: number | null;
  firstFailedAt: string | null;
  masteredAt: string | null;
  lastAttemptAt: string | null;
  sourceLesson: { id: string; title: string; position: number } | null;
  history: { score: number; at: string; kind: string }[];
  missed: string[];
  review: { explanation: string; createdAt: string } | null;
}

export interface MasteryView {
  summary: { weak: number; practicing: number; masteredAfterWeak: number; strong: number; firstAverage: number | null; currentAverage: number | null };
  topics: MasteryTopic[];
}

export interface TaskAttempt {
  attemptNo: number;
  kind: 'INITIAL' | 'RESUBMIT' | 'VARIATION' | string;
  answer: string | null;
  attachment?: boolean | null;
  score: number | null;
  feedback: string | null;
  createdAt: string;
}

export async function getMyMastery(courseId: string): Promise<MasteryView> {
  return (await apiClient.get<MasteryView>(`${LEARN}/courses/${encodeURIComponent(courseId)}/mastery`)).data;
}

// One reinforcement round on a weak topic from the queue (works after the lesson ended; capped per day there).
export async function practiceWeakTopic(courseId: string, masteryId: string): Promise<RemedialRound> {
  return (await apiClient.post<RemedialRound>(`${LEARN}/courses/${encodeURIComponent(courseId)}/mastery/${encodeURIComponent(masteryId)}/practice`, {}, { timeout: 120_000 })).data;
}

export async function getTaskAttempts(taskId: string): Promise<TaskAttempt[]> {
  return (await apiClient.get<{ attempts: TaskAttempt[] }>(`${LEARN}/tasks/${encodeURIComponent(taskId)}/attempts`)).data.attempts;
}
