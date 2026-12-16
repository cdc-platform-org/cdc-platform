import apiClient from './apiClient';
import {
  LiveTraining,
  LiveTrainingLead,
  LiveTrainingLeadStatus,
  LiveTrainingEnrollment,
  LiveTrainingExamSession,
  ExamSessionStatus,
  LiveTrainingPriceType,
} from '../types/liveTraining';
import { CourseLanguage } from '../types/lms';

export async function getAdminLiveTrainings(): Promise<LiveTraining[]> {
  const response = await apiClient.get<{ data: LiveTraining[] }>('/admin/live-trainings');
  return response.data.data;
}

export interface LiveTrainingPayload {
  title: string;
  description: string;
  category: string;
  scheduledAt: string;
  titleEn?: string | null;
  descriptionEn?: string | null;
  price?: number | null;
  discountPercent?: number | null;
  discountEndDate?: string | null;
  isOnSale?: boolean;
  discountBadgeText?: string | null;
  thumbnailUrl?: string;
  thumbnailUrlEn?: string;
  videoUrl?: string;
  minCapacity?: number;
  maxCapacity: number;
  published?: boolean;
  language?: CourseLanguage;
  meetingUrl?: string;
  classroomUrl?: string;
  recordingUrl?: string;
  startDate?: string | null;
  endDate?: string | null;
  priceType?: LiveTrainingPriceType;
  durationMonths?: number | null;
  scheduleDays?: string | null;
  trainerVideoUrl?: string;
  mediaConsentFormUrl?: string;
  synopsisKa?: string | null;
  synopsisEn?: string | null;
  synopsisRu?: string | null;
}

export async function createLiveTraining(payload: LiveTrainingPayload): Promise<LiveTraining> {
  const response = await apiClient.post<{ data: LiveTraining }>('/admin/live-trainings', payload);
  return response.data.data;
}

export async function updateLiveTraining(id: string, payload: Partial<LiveTrainingPayload>): Promise<LiveTraining> {
  const response = await apiClient.put<{ data: LiveTraining }>(`/admin/live-trainings/${id}`, payload);
  return response.data.data;
}

export interface GenerateWorkspaceResult {
  meetingUrl: string | null;
  classroomUrl: string | null;
  errors: string[];
}

// Pre-fills the form's own meetingUrl/classroomUrl inputs — never persists
// anything itself, works identically for a draft that hasn't been saved
// yet and for an existing training (see the backend route's own comment).
export async function generateLiveTrainingWorkspace(params: {
  title: string;
  scheduledAt: string;
  category?: string;
}): Promise<GenerateWorkspaceResult> {
  const response = await apiClient.post<{ data: GenerateWorkspaceResult }>('/admin/live-trainings/generate-workspace', params);
  return response.data.data;
}

// Throws an axios error with response.status === 409 and
// response.data.enrollmentCount when the training has real enrollments and
// `force` wasn't passed — see the backend route's own comment.
export async function deleteLiveTraining(id: string, force = false): Promise<void> {
  await apiClient.delete(`/admin/live-trainings/${id}`, { params: force ? { force: true } : undefined });
}

export async function uploadLiveTrainingImage(file: File): Promise<string> {
  const formData = new FormData();
  formData.append('image', file);
  const response = await apiClient.post<{ data: { url: string } }>('/admin/live-trainings/upload-image', formData);
  return response.data.data.url;
}

export async function getLiveTrainingLeads(trainingId: string): Promise<LiveTrainingLead[]> {
  const response = await apiClient.get<{ data: LiveTrainingLead[] }>(`/admin/live-trainings/${trainingId}/leads`);
  return response.data.data;
}

export async function updateLiveTrainingLead(
  leadId: string,
  payload: { status?: LiveTrainingLeadStatus; adminNote?: string | null }
): Promise<LiveTrainingLead> {
  const response = await apiClient.patch<{ data: LiveTrainingLead }>(`/admin/live-trainings/leads/${leadId}`, payload);
  return response.data.data;
}

// Same blob-download pattern as billingService.downloadSubscriptionInvoice —
// the caller creates an object URL and clicks a throwaway <a download>.
export async function exportLiveTrainingLeadsCsv(trainingId: string): Promise<Blob> {
  const response = await apiClient.get(`/admin/live-trainings/${trainingId}/leads/export`, { responseType: 'blob' });
  return response.data;
}

// The real, account-based cohort roster — distinct from the anonymous
// leads queue above.
export async function getLiveTrainingEnrollments(trainingId: string): Promise<LiveTrainingEnrollment[]> {
  const response = await apiClient.get<{ data: LiveTrainingEnrollment[] }>(`/admin/live-trainings/${trainingId}/enrollments`);
  return response.data.data;
}

// "✨ Regenerate AI Synopsis" — re-runs the recordingUrl -> audio -> Gemini
// pipeline on demand (Backend/src/services/liveTrainingSynopsisService.ts),
// independent of the auto-trigger that fires when recordingUrl itself
// changes. 202 — the pipeline runs fire-and-forget server-side; poll
// getAdminLiveTrainings()/re-fetch to see synopsisStatus flip to COMPLETED.
export async function regenerateLiveTrainingSynopsis(trainingId: string): Promise<void> {
  await apiClient.post(`/admin/live-trainings/${trainingId}/regenerate-synopsis`);
}

// Manual roster grant — admin override for bank-transfer/offline payments
// that never went through online checkout or the self-serve free enroll
// flow. Same shape/posture as adminFinanceService.ts's grantCourseAccess.
export interface GrantLiveTrainingEnrollmentPayload {
  userEmail?: string;
  userId?: string;
  note?: string;
}

export async function grantLiveTrainingEnrollment(
  trainingId: string,
  payload: GrantLiveTrainingEnrollmentPayload
): Promise<LiveTrainingEnrollment> {
  const response = await apiClient.post<{ data: LiveTrainingEnrollment }>(`/admin/live-trainings/${trainingId}/grant`, payload);
  return response.data.data;
}

// Marks one seat COMPLETED — the trigger for automatic Graduate status
// (isVerifiedGraduate, unlimited forum posting) + a congrats
// notification/email. See Backend's graduateStatusService.
export async function completeLiveTrainingEnrollment(trainingId: string, enrollmentId: string): Promise<LiveTrainingEnrollment> {
  const response = await apiClient.post<{ data: LiveTrainingEnrollment }>(
    `/admin/live-trainings/${trainingId}/enrollments/${enrollmentId}/complete`
  );
  return response.data.data;
}

// Bulk variant — marks every currently-ACTIVE seat in this cohort COMPLETED
// in one call (the common case: the whole intensive finishes together).
export async function completeAllLiveTrainingEnrollments(trainingId: string): Promise<{ completedCount: number }> {
  const response = await apiClient.post<{ data: { completedCount: number } }>(`/admin/live-trainings/${trainingId}/complete-all`);
  return response.data.data;
}

// ============================================================
// FINAL EXAM — same AI generator/candidate-link mechanism as the standalone
// Business exam-proctoring tool, exposed here so a SUPER_ADMIN/MANAGER
// admin can generate and share a cohort's final exam without needing a
// separate Client account.
// ============================================================
export interface CreateLiveTrainingExamPayload {
  title: string;
  description?: string;
  topic: string;
  rawContent?: string;
  mcqCount: number;
  includeCodeQuestion?: boolean;
  durationMinutes: number;
}

export async function getLiveTrainingExamSessions(trainingId: string): Promise<LiveTrainingExamSession[]> {
  const response = await apiClient.get<{ data: LiveTrainingExamSession[] }>(`/admin/live-trainings/${trainingId}/exam-sessions`);
  return response.data.data;
}

export async function createLiveTrainingExamSession(
  trainingId: string,
  payload: CreateLiveTrainingExamPayload
): Promise<LiveTrainingExamSession> {
  const response = await apiClient.post<{ data: LiveTrainingExamSession }>(`/admin/live-trainings/${trainingId}/exam-sessions`, payload);
  return response.data.data;
}

export async function updateLiveTrainingExamSessionStatus(
  trainingId: string,
  sessionId: string,
  status: ExamSessionStatus
): Promise<LiveTrainingExamSession> {
  const response = await apiClient.patch<{ data: LiveTrainingExamSession }>(
    `/admin/live-trainings/${trainingId}/exam-sessions/${sessionId}`,
    { status }
  );
  return response.data.data;
}

export async function deleteLiveTrainingExamSession(trainingId: string, sessionId: string): Promise<void> {
  await apiClient.delete(`/admin/live-trainings/${trainingId}/exam-sessions/${sessionId}`);
}

// Approve (publishes) / request changes / reject a trainer-proposed training.
export async function reviewTrainerLiveTraining(
  id: string,
  action: 'APPROVE' | 'REQUEST_REVISION' | 'REJECT',
  note?: string
): Promise<LiveTraining> {
  const response = await apiClient.post<{ data: LiveTraining }>(`/admin/live-trainings/${id}/review`, { action, note });
  return response.data.data;
}
