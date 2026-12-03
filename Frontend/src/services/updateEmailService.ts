/**
 * API client for update e-mails (news about new courses, workshops and platform updates).
 * - Dashboard toggle: GET/PATCH /notifications/email-preferences (login required, own account only).
 * - Unsubscribe page: GET/POST /notifications/unsubscribe and POST /notifications/resubscribe, authorised by the
 *   signed token from the e-mail link (no login). GET only reads; only the POSTs change anything.
 * - Admin: /admin/update-announcements.
 */
import apiClient from './apiClient';

export interface EmailUpdatesState {
  subscribed: boolean;
  optedInAt: string | null;
  unsubscribedAt: string | null;
  locale: string | null;
}

export async function getEmailPreferences(): Promise<EmailUpdatesState> {
  const response = await apiClient.get<{ data: EmailUpdatesState }>('/notifications/email-preferences');
  return response.data.data;
}

export async function setEmailPreferences(emailUpdatesOptIn: boolean, locale?: string): Promise<EmailUpdatesState> {
  const response = await apiClient.patch<{ data: EmailUpdatesState }>('/notifications/email-preferences', { emailUpdatesOptIn, locale });
  return response.data.data;
}

export interface UnsubscribeStatus {
  subscribed: boolean;
  /** Masked address (g***@gmail.com), enough to recognise it. */
  email: string;
}

const tokenQuery = (token: string) => ({ params: { token } });

export async function getUnsubscribeStatus(token: string): Promise<UnsubscribeStatus> {
  const response = await apiClient.get<{ data: UnsubscribeStatus }>('/notifications/unsubscribe', tokenQuery(token));
  return response.data.data;
}

export async function confirmUnsubscribe(token: string): Promise<void> {
  await apiClient.post('/notifications/unsubscribe', null, tokenQuery(token));
}

export async function resubscribeWithToken(token: string): Promise<void> {
  await apiClient.post('/notifications/resubscribe', null, tokenQuery(token));
}

// --- Admin: "send an update notification to subscribers" ---
export interface UpdateAnnouncementInput {
  title: string;
  titleEn?: string;
  body: string;
  bodyEn?: string;
  linkPath?: string;
}

export interface UpdateAnnouncementRow {
  id: string;
  title: string;
  titleEn: string | null;
  body: string;
  bodyEn: string | null;
  linkPath: string | null;
  createdAt: string;
  delivery: Partial<Record<'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED', number>>;
}

export interface UpdateEventSummary {
  eventKey: string;
  eventType: string;
  counts: Partial<Record<'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED', number>>;
}

export async function getUpdateAnnouncements(): Promise<{ subscribers: number; announcements: UpdateAnnouncementRow[]; events: UpdateEventSummary[] }> {
  const response = await apiClient.get('/admin/update-announcements');
  return response.data.data;
}

export async function createUpdateAnnouncement(input: UpdateAnnouncementInput): Promise<{ recipients: number }> {
  const response = await apiClient.post('/admin/update-announcements', input);
  return response.data.data;
}
