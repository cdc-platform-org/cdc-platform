/**
 * @fileoverview Typed frontend API client for Live Classroom multi-screen sharing,
 * session recording storage, and automated student email notifications.
 */

import api from './apiClient';

export interface StudentScreenFrame {
  userId: string;
  studentName: string;
  studentEmail: string;
  imageDataUrl: string;
  activeTool?: string;
  updatedAt: number;
}

export interface ClassroomRecordingRecord {
  id: string;
  trainingId: string;
  title: string;
  recordingUrl: string;
  recordedBy: string;
  createdAt: string;
  emailedToCount: number;
}

export async function pushStudentScreenFrame(
  trainingId: string,
  payload: { imageDataUrl: string; studentName?: string; activeTool?: string }
): Promise<void> {
  await api.post(`/live-classroom/${encodeURIComponent(trainingId)}/screen-frame`, payload);
}

export async function stopStudentScreenShare(trainingId: string): Promise<void> {
  await api.delete(`/live-classroom/${encodeURIComponent(trainingId)}/screen-frame`);
}

export async function fetchClassroomState(trainingId: string): Promise<{
  screens: StudentScreenFrame[];
  recordings: ClassroomRecordingRecord[];
  canManage: boolean;
}> {
  const res = await api.get(`/live-classroom/${encodeURIComponent(trainingId)}/screens`);
  return res.data;
}

export async function saveRecordingAndNotifyStudents(
  trainingId: string,
  recording: Blob
): Promise<ClassroomRecordingRecord> {
  const form = new FormData();
  form.append('file', recording, 'classroom-recording.webm');
  const res = await api.post(`/live-classroom/${encodeURIComponent(trainingId)}/recordings/upload`, form);
  return res.data.record;
}
// ---- Room info, chat and presence (Backend routes/liveClassroom.ts) ----

export interface ClassroomInfo {
  id: string;
  title: string;
  titleEn: string | null;
  format: 'TRAINING' | 'WORKSHOP' | null;
  scheduledAt: string;
  startDate: string | null;
  endDate: string | null;
  // Null for a student outside the join window (2h before start to end).
  meetingUrl: string | null;
  classroomUrl: string | null;
  hasMeetingUrl: boolean;
  canManage: boolean;
  isAssignedTrainer: boolean;
  presenceHeartbeatSeconds: number;
}

export interface ClassroomChatMessage {
  id: string;
  userId: string;
  authorName: string;
  isTrainer: boolean;
  body: string;
  createdAt: string;
}

export async function fetchClassroomInfo(trainingId: string): Promise<ClassroomInfo> {
  const res = await api.get<{ data: ClassroomInfo }>(`/live-classroom/${encodeURIComponent(trainingId)}/info`);
  return res.data.data;
}

export async function fetchClassroomMessages(trainingId: string, after?: string): Promise<ClassroomChatMessage[]> {
  const res = await api.get<{ data: ClassroomChatMessage[] }>(`/live-classroom/${encodeURIComponent(trainingId)}/messages`, {
    params: after ? { after } : undefined,
  });
  return res.data.data;
}

export async function sendClassroomMessage(trainingId: string, body: string): Promise<ClassroomChatMessage> {
  const res = await api.post<{ data: ClassroomChatMessage }>(`/live-classroom/${encodeURIComponent(trainingId)}/messages`, { body });
  return res.data.data;
}

export async function hideClassroomMessage(trainingId: string, messageId: string): Promise<void> {
  await api.delete(`/live-classroom/${encodeURIComponent(trainingId)}/messages/${encodeURIComponent(messageId)}`);
}

export async function sendClassroomPresence(trainingId: string): Promise<void> {
  await api.post(`/live-classroom/${encodeURIComponent(trainingId)}/presence`);
}
