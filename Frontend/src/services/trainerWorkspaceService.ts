import apiClient from './apiClient';

// ============================================================
// IAKO Trainer Tools — Frontend service for the authenticated
// Trainer workspace (Backend routes/trainerWorkspace.ts).
// Every endpoint is server-authorization-scoped; nothing here
// is a broad admin surface.
// ============================================================

export interface TrainerMe {
  isTrainer: boolean;
  // Same trainer/mentor status also unlocks the Instructor Studio.
  canUploadCourses?: boolean;
  id?: string;
  createdAt?: string;
}

export interface MyAssignedLiveTraining {
  id: string;
  title: string;
  titleEn: string | null;
  description: string;
  category: string;
  scheduledAt: string;
  published: boolean;
  thumbnailUrl: string | null;
  meetingUrl: string | null;
  classroomUrl: string | null;
  recordingUrl: string | null;
  trainerVideoUrl: string | null;
  maxCapacity: number;
  startDate: string | null;
  endDate: string | null;
  participantCount: number;
  assignedAt: string;
  // Trainer-proposed trainings (Backend routes/trainerLiveTrainings.ts).
  format?: TrainingFormat;
  language?: 'GEORGIAN' | 'ENGLISH' | 'BOTH';
  price?: number | null;
  priceType?: 'MONTHLY' | 'TOTAL';
  durationMonths?: number | null;
  scheduleDays?: string | null;
  videoUrl?: string | null;
  createdByUserId?: string | null;
  reviewStatus?: TrainingReviewStatus | null;
  reviewNote?: string | null;
}

export type TrainingFormat = 'TRAINING' | 'WORKSHOP';
export type TrainingReviewStatus = 'PENDING_REVIEW' | 'NEEDS_REVISION' | 'APPROVED' | 'REJECTED';

// Fields a trainer may send; price is in tetri (minor units).
export interface TrainerTrainingInput {
  title: string;
  description: string;
  category: string;
  format: TrainingFormat;
  language: 'GEORGIAN' | 'ENGLISH' | 'BOTH';
  price: number;
  priceType: 'MONTHLY' | 'TOTAL';
  durationMonths: number | null;
  scheduledAt: string;
  startDate: string | null;
  endDate: string | null;
  scheduleDays: string | null;
  maxCapacity: number;
  meetingUrl: string;
  videoUrl: string;
}

export interface TrainerParticipantEnrollment {
  id: string;
  status: string;
  enrolledAt: string;
  user: { id: string; name: string; email: string };
}

// Same wire shape as the learner guide (see trainingGuideService.ts), plus
// per-day completion metrics for the trainer's elevated/admin-equivalent view.
export interface TrainerGuide {
  training: { id: string; title: string };
  settings: {
    timeZone: string;
    paused: boolean;
    startDate: string | null;
    visibility: string;
    currentDayOverride: number | null;
  };
  currentDayNumber: number | null;
  days: Array<{
    id: string;
    dayNumber: number;
    title: string;
    summary: string;
    published: boolean;
    scheduledDate: string | null;
    sourcePages: number[];
    sections: Array<{
      id: string;
      kind: string;
      title: string;
      items: Array<{ id: string; title: string; body: string; language?: string; url?: string }>;
    }>;
  }>;
  metrics: Array<{ dayId: string; dayNumber: number; totalParticipants: number; completedParticipants: number }>;
}

// Trainer-side update payload — intentionally narrower than the admin
// TrainingDayInput (Backend rejects renumbering/moving a day outright).
export interface TrainerGuideDayInput {
  dayNumber: number;
  title: string;
  summary: string;
  published: boolean;
  scheduledDate: string | null;
  sourcePages: number[];
  sections: TrainerGuide['days'][number]['sections'];
}

export async function getTrainerMe(): Promise<TrainerMe> {
  const response = await apiClient.get<{ data: TrainerMe }>('/trainer/me', { silent401: true });
  return response.data.data;
}

export async function getMyAssignedTrainings(): Promise<MyAssignedLiveTraining[]> {
  const response = await apiClient.get<{ data: MyAssignedLiveTraining[] }>('/trainer/live-trainings');
  return response.data.data;
}

export async function getAssignedTraining(id: string): Promise<MyAssignedLiveTraining> {
  const response = await apiClient.get<{ data: MyAssignedLiveTraining }>(`/trainer/live-trainings/${encodeURIComponent(id)}`);
  return response.data.data;
}

export async function getAssignedTrainingParticipants(id: string): Promise<TrainerParticipantEnrollment[]> {
  const response = await apiClient.get<{ data: TrainerParticipantEnrollment[] }>(
    `/trainer/live-trainings/${encodeURIComponent(id)}/participants`
  );
  return response.data.data;
}

export async function getAssignedTrainingGuide(id: string): Promise<TrainerGuide> {
  const response = await apiClient.get<{ data: TrainerGuide }>(`/trainer/live-trainings/${encodeURIComponent(id)}/guides`);
  return response.data.data;
}

export async function updateAssignedTrainingGuideDay(
  trainingId: string,
  dayId: string,
  day: TrainerGuideDayInput
): Promise<void> {
  await apiClient.put(
    `/trainer/live-trainings/${encodeURIComponent(trainingId)}/guides/days/${encodeURIComponent(dayId)}`,
    day
  );
}

// Reuses the same public/trainer video upload middleware as the
// DigitalProduct previewVideoUrl flow (Backend productUploads.ts) — a single
// `video` form field with the same size/type limits.
export async function uploadTrainerVideo(trainingId: string, file: File): Promise<string> {
  const form = new FormData();
  form.append('video', file);
  const response = await apiClient.post<{ data: { trainerVideoUrl: string | null } }>(
    `/trainer/live-trainings/${encodeURIComponent(trainingId)}/trainer-video`,
    form
  );
  return response.data.data.trainerVideoUrl ?? '';
}

export async function deleteTrainerVideo(trainingId: string): Promise<void> {
  await apiClient.delete(`/trainer/live-trainings/${encodeURIComponent(trainingId)}/trainer-video`);
}

// ---- Trainer-proposed trainings & workshops (admin approves before publish) ----

export async function createTrainerTraining(input: TrainerTrainingInput): Promise<MyAssignedLiveTraining> {
  const response = await apiClient.post<{ data: MyAssignedLiveTraining }>('/trainer/live-trainings', input);
  return response.data.data;
}

export async function updateTrainerTraining(id: string, input: Partial<TrainerTrainingInput>): Promise<MyAssignedLiveTraining> {
  const response = await apiClient.put<{ data: MyAssignedLiveTraining }>(`/trainer/live-trainings/${encodeURIComponent(id)}`, input);
  return response.data.data;
}

export async function resubmitTrainerTraining(id: string): Promise<void> {
  await apiClient.post(`/trainer/live-trainings/${encodeURIComponent(id)}/submit`);
}

export async function uploadTrainerTrainingThumbnail(id: string, file: File): Promise<string | null> {
  const form = new FormData();
  form.append('image', file);
  const response = await apiClient.post<{ data: MyAssignedLiveTraining }>(`/trainer/live-trainings/${encodeURIComponent(id)}/thumbnail`, form);
  return response.data.data.thumbnailUrl;
}

// ---- Cohort tools (Backend routes/trainerClassroomTools.ts) ----

export interface TrainerParticipantDetail extends TrainerParticipantEnrollment {
  userId: string;
  completedAt: string | null;
  certificateCode: string | null;
  certificateEmailed: boolean;
  daysPresent: number;
  minutesPresent: number;
  bestExamScore: number | null;
}

export interface TrainerExamSession {
  id: string;
  title: string;
  topic: string;
  status: 'ACTIVE' | 'CLOSED';
  mcqCount: number;
  durationMinutes: number;
  showResultsToCandidate: boolean;
  candidateToken: string;
  createdAt: string;
  _count: { submissions: number; questions: number };
}

export interface TrainerExamSubmission {
  id: string;
  candidateName: string;
  candidateEmail: string;
  status: 'IN_PROGRESS' | 'COMPLETED' | 'FLAGGED' | string;
  totalScore: number | null;
  integrityScore: number | null;
  proctoringViolations: number;
  startedAt: string;
  completedAt: string | null;
}

export interface TrainerExamDetail {
  id: string;
  title: string;
  status: 'ACTIVE' | 'CLOSED';
  questions: Array<{ id: string; order: number; type: string; question: string; options: Record<string, string> | null; correctAnswer: string | null; explanation: string | null }>;
  submissions: TrainerExamSubmission[];
}

export interface TrainerExamInput {
  title: string;
  topic: string;
  rawContent?: string;
  mcqCount: number;
  durationMinutes: number;
  includePracticalQuestion: boolean;
  showResultsToCandidate: boolean;
}

export interface AttendanceCell { present: boolean; minutes: number; manual: boolean }
export interface TrainerAttendance {
  dates: string[];
  students: Array<{ userId: string; enrollmentId: string; name: string; email: string; status: string; days: Record<string, AttendanceCell>; daysPresent: number; totalMinutes: number }>;
}

const base = (id: string) => `/trainer/live-trainings/${encodeURIComponent(id)}`;

export async function getTrainingParticipantDetails(id: string): Promise<TrainerParticipantDetail[]> {
  const response = await apiClient.get<{ data: TrainerParticipantDetail[] }>(`${base(id)}/participants`);
  return response.data.data;
}

export async function completeParticipant(id: string, enrollmentId: string): Promise<{ certificateCode: string | null }> {
  const response = await apiClient.post<{ data: { certificateCode: string | null } }>(`${base(id)}/enrollments/${encodeURIComponent(enrollmentId)}/complete`);
  return response.data.data;
}

export async function completeAllParticipants(id: string): Promise<{ completedCount: number; certificateCount: number }> {
  const response = await apiClient.post<{ data: { completedCount: number; certificateCount: number } }>(`${base(id)}/complete-all`, {});
  return response.data.data;
}

export async function addGuideDay(id: string, day: { title: string; summary: string; published: boolean; scheduledDate: string | null }): Promise<void> {
  await apiClient.post(`${base(id)}/guides/days`, { ...day, sections: [] });
}

export async function deleteGuideDay(id: string, dayId: string): Promise<void> {
  await apiClient.delete(`${base(id)}/guides/days/${encodeURIComponent(dayId)}`);
}

export async function getTrainingExams(id: string): Promise<TrainerExamSession[]> {
  const response = await apiClient.get<{ data: TrainerExamSession[] }>(`${base(id)}/exam-sessions`);
  return response.data.data;
}

export async function createTrainingExam(id: string, input: TrainerExamInput): Promise<void> {
  await apiClient.post(`${base(id)}/exam-sessions`, input, { timeout: 180_000 });
}

export async function getTrainingExam(id: string, sessionId: string): Promise<TrainerExamDetail> {
  const response = await apiClient.get<{ data: TrainerExamDetail }>(`${base(id)}/exam-sessions/${encodeURIComponent(sessionId)}`);
  return response.data.data;
}

export async function updateTrainingExam(id: string, sessionId: string, patch: { status?: 'ACTIVE' | 'CLOSED'; showResultsToCandidate?: boolean }): Promise<void> {
  await apiClient.patch(`${base(id)}/exam-sessions/${encodeURIComponent(sessionId)}`, patch);
}

export async function deleteTrainingExam(id: string, sessionId: string): Promise<void> {
  await apiClient.delete(`${base(id)}/exam-sessions/${encodeURIComponent(sessionId)}`);
}

export async function getTrainingAttendance(id: string): Promise<TrainerAttendance> {
  const response = await apiClient.get<{ data: TrainerAttendance }>(`${base(id)}/attendance`);
  return response.data.data;
}

export async function markAttendance(id: string, userId: string, date: string, present: boolean): Promise<AttendanceCell> {
  const response = await apiClient.put<{ data: AttendanceCell }>(`${base(id)}/attendance`, { userId, date, present });
  return response.data.data;
}
