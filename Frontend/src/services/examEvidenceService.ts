/**
 * API client for exam violation evidence (camera frames kept with a proctoring violation).
 * Backend: routes/examEvidence.ts (mounted at /api/exam-proctoring/evidence). Logic: Backend services/examEvidence.
 * Exports: uploadEvidenceFrame (candidate), listSubmissionEvidence, getEvidenceUrl, deleteSubmissionEvidence (owner / admin).
 */
import apiClient from './apiClient';
import type { ProctoringEventType } from './examProctoringService';

export type EvidenceSeverity = 'LOW' | 'MEDIUM' | 'HIGH';

export interface EvidenceItem {
  id: string;
  type: ProctoringEventType;
  severity: EvidenceSeverity;
  confidence: number | null;
  reason: string | null;
  capturedAt: string;
  clientDetectedAt: string | null;
}

export interface UploadFrameInput {
  type: ProctoringEventType;
  frame: Blob;
  reason?: string;
  confidence?: number;
  detectedAt: string;
}

/** Candidate side (no account): the attempt token is the credential. Best effort - callers ignore a failure. */
export async function uploadEvidenceFrame(submissionToken: string, input: UploadFrameInput): Promise<void> {
  const form = new FormData();
  form.append('type', input.type);
  if (input.reason) form.append('reason', input.reason);
  if (input.confidence !== undefined) form.append('confidence', String(input.confidence));
  form.append('detectedAt', input.detectedAt);
  form.append('frame', input.frame, 'frame.jpg');
  await apiClient.post(`/exam-proctoring/evidence/frames/${submissionToken}`, form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 20_000 });
}

export async function listSubmissionEvidence(submissionId: string): Promise<EvidenceItem[]> {
  const response = await apiClient.get<{ data: EvidenceItem[] }>(`/exam-proctoring/evidence/submissions/${submissionId}`);
  return response.data.data;
}

/** A signed link that works for a few minutes; ask again for every view instead of keeping it. */
export async function getEvidenceUrl(evidenceId: string): Promise<{ url: string; expiresInMinutes: number }> {
  const response = await apiClient.get<{ data: { url: string; expiresInMinutes: number } }>(`/exam-proctoring/evidence/items/${evidenceId}/url`);
  return response.data.data;
}

export async function deleteSubmissionEvidence(submissionId: string): Promise<number> {
  const response = await apiClient.delete<{ data: { deleted: number } }>(`/exam-proctoring/evidence/submissions/${submissionId}`);
  return response.data.data.deleted;
}
