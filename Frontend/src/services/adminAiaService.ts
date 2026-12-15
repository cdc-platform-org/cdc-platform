// Admin API client for the AIA hub (Backend: routes/admin/adminAia.ts): analytics, CSV export, mentor / trial / exam settings.
import apiClient from './apiClient';

export interface AiaAnalytics {
  range: { from: string; to: string };
  funnel: { key: 'registered' | 'diagnostic' | 'syllabus' | 'exam' | 'certificate'; people: number }[];
  examPassed: number;
  active: { dau: number; wau: number; mau: number };
  languages: { ka: number; en: number; other: number };
  daily: { day: string; visitors: number }[];
}

export interface AiaSettings {
  schemaVersion: 1;
  mentor: { dailyMessages: number; dailyAiCalls: number; dailyEscalations: number };
  trial: { dailyMessages: number; dailyAiCalls: number };
  exam: { defaultPassMark: number };
}

export async function getAiaAnalytics(from: string, to: string): Promise<AiaAnalytics> {
  const { data } = await apiClient.get<{ data: AiaAnalytics }>('/admin/aia/analytics', { params: { from, to } });
  return data.data;
}

export async function downloadAiaAnalyticsCsv(from: string, to: string): Promise<Blob> {
  const { data } = await apiClient.get<Blob>('/admin/aia/analytics.csv', { params: { from, to }, responseType: 'blob' });
  return data;
}

export async function getAiaSettings(): Promise<AiaSettings> {
  const { data } = await apiClient.get<{ data: AiaSettings }>('/admin/aia/settings');
  return data.data;
}

export async function saveAiaSettings(settings: AiaSettings): Promise<AiaSettings> {
  const { data } = await apiClient.put<{ data: AiaSettings }>('/admin/aia/settings', settings);
  return data.data;
}
