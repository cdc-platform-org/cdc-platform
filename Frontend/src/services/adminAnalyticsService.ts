import apiClient from './apiClient';

export interface AnalyticsOverview {
  totalRevenue: number;
  totalSalesCount: number;
  activeEnrolledStudents: number;
  monthlySales: { month: string; revenue: number; count: number }[];
  topCourses: { courseId: string; courseTitle: string; revenue: number; salesCount: number }[];
}

export async function getAnalyticsOverview(): Promise<AnalyticsOverview> {
  const response = await apiClient.get<{ data: AnalyticsOverview }>('/admin/analytics/overview');
  return response.data.data;
}

export interface TrafficReport {
  days: number;
  totals: { visitors: number; pageViews: number; clicks: number; consentedSessions: number; signedInUsers: number };
  daily: { day: string; visitors: number; pageViews: number; clicks: number }[];
  topPages: { path: string; views: number; visitors: number }[];
  topCourses: { courseId: string; title: string | null; views: number; clicks: number; enrollments: number }[];
  referrers: { referrer: string; visitors: number }[];
  devices: { device: string; visitors: number }[];
  flows: { from: string; to: string; count: number }[];
}

export interface TrafficSession {
  sessionId: string;
  events: number;
  first: string;
  last: string;
  device: string | null;
  entry: string;
  user: { email: string | null; name: string | null } | null;
}

export interface TrafficTrailEvent {
  type: 'page_view' | 'click';
  path: string;
  target: string | null;
  courseId: string | null;
  createdAt: string;
}

export async function getTrafficReport(days: number): Promise<TrafficReport> {
  const response = await apiClient.get<{ data: TrafficReport }>('/admin/analytics/traffic', { params: { days } });
  return response.data.data;
}

export async function getTrafficSessions(days: number, email?: string): Promise<TrafficSession[]> {
  const response = await apiClient.get<{ data: TrafficSession[] }>('/admin/analytics/traffic/sessions', {
    params: { days, ...(email ? { email } : {}) },
  });
  return response.data.data;
}

export async function getTrafficSessionTrail(sessionId: string): Promise<TrafficTrailEvent[]> {
  const response = await apiClient.get<{ data: TrafficTrailEvent[] }>(`/admin/analytics/traffic/sessions/${sessionId}`);
  return response.data.data;
}
