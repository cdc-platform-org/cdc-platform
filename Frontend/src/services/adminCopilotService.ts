/** Admin assistant "Iako" (SUPER_ADMIN only). Backend: routes/admin/adminCopilot.ts (/api/admin/copilot). */
import apiClient from './apiClient';

export interface CopilotMessage { role: 'user' | 'assistant'; content: string }
export interface PreviewChange { field: string; from: string; to: string }
export interface CopilotPreview {
  summary: string;
  target: { type: string; id: string; label: string };
  changes: PreviewChange[];
  warnings?: string[];
}
export interface PendingAction { id: string; tool: string; preview: CopilotPreview; expiresAt: string }
export interface CopilotTurn { reply: string; pending: PendingAction[]; toolsUsed: string[] }

export async function sendCopilotChat(messages: CopilotMessage[]): Promise<CopilotTurn> {
  return (await apiClient.post<{ data: CopilotTurn }>('/admin/copilot/chat', { messages }, { timeout: 180_000 })).data.data;
}
export async function listPendingCopilotActions(): Promise<PendingAction[]> {
  return (await apiClient.get<{ data: PendingAction[] }>('/admin/copilot/actions')).data.data;
}
export async function confirmCopilotAction(id: string): Promise<{ status: 'APPLIED'; summary: string }> {
  return (await apiClient.post<{ data: { status: 'APPLIED'; summary: string } }>(`/admin/copilot/actions/${id}/confirm`, undefined, { timeout: 300_000 })).data.data;
}
export async function cancelCopilotAction(id: string): Promise<void> {
  await apiClient.post(`/admin/copilot/actions/${id}/cancel`);
}
