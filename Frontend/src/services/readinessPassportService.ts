/**
 * @fileoverview Typed frontend API client for Pre-Exam Readiness Dossiers
 * and Student Digital Skill Passports.
 */

import api from './apiClient';

export interface ReadinessRecord {
  id: string;
  userId: string;
  courseId: string;
  aiMentorScore: number;
  attendanceScore: number;
  assignmentsScore: number;
  lecturerScore: number;
  totalScore: number;
  aiCritique?: string | null;
  lecturerNote?: string | null;
  lecturerName?: string | null;
  evaluatedAt: string;
}

export interface ReadinessResponse {
  record: ReadinessRecord;
  eligibleForExam: boolean;
  threshold: number;
  courseTitle?: string;
  aiCritique?: string;
}

export async function getCourseReadiness(courseId: string): Promise<ReadinessResponse> {
  const res = await api.get(`/readiness/${encodeURIComponent(courseId)}`);
  return res.data;
}

export async function evaluateWorkWithAi(
  courseId: string,
  payload: { lessonTitle?: string; assignmentPrompt?: string; submissionNote?: string; hasFile?: boolean }
): Promise<ReadinessResponse> {
  const res = await api.post(`/readiness/${encodeURIComponent(courseId)}/ai-evaluate`, payload);
  return res.data;
}

export async function pingAttendanceCheckpoint(
  courseId: string,
  checkpointPassed: boolean
): Promise<ReadinessResponse> {
  const res = await api.post(`/readiness/${encodeURIComponent(courseId)}/attendance-ping`, {
    checkpointPassed,
  });
  return res.data;
}
// ---- Admin: lecturer grading (/admin/lecturer-grading) ----

export interface GradableCourse {
  id: string;
  title: string;
  status: string;
}

export interface GradingStudent {
  studentId: string;
  name: string;
  email: string;
  aiMentorScore: number;
  attendanceScore: number;
  assignmentsScore: number;
  lecturerScore: number;
  totalScore: number;
  eligibleForExam: boolean;
  graded: boolean;
  lecturerNote: string | null;
  lecturerName: string | null;
}

export interface GradingPage {
  students: GradingStudent[];
  total: number;
  page: number;
  pages: number;
  threshold: number;
}

export async function getGradableCourses(): Promise<GradableCourse[]> {
  const res = await api.get('/readiness/admin/courses');
  return res.data.data;
}

export async function getGradingStudents(courseId: string, search: string, page: number): Promise<GradingPage> {
  const res = await api.get(`/readiness/admin/courses/${encodeURIComponent(courseId)}/students`, { params: { search: search || undefined, page } });
  return res.data.data;
}

export async function saveLecturerGrade(courseId: string, studentId: string, lecturerScore: number, lecturerNote: string): Promise<void> {
  await api.post(`/readiness/${encodeURIComponent(courseId)}/lecturer-grade`, { studentId, lecturerScore, lecturerNote });
}
