// API client for the removed admin menu entries (Backend routes/admin/adminSidebarConfig.ts).
import apiClient from './apiClient';

export async function getSidebarConfig(): Promise<string[]> {
  const response = await apiClient.get<{ data: { removed: string[] } }>('/admin/sidebar-config');
  return response.data.data.removed;
}

export async function saveSidebarConfig(removed: string[]): Promise<void> {
  await apiClient.put('/admin/sidebar-config', { removed });
}
