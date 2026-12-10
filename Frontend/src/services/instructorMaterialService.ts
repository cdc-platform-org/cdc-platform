// API client for a trainer's private course material (backend: routes/instructor/materials.ts).
import apiClient from './apiClient';

export interface CourseMaterial {
  id: string;
  filename: string;
  status: 'PROCESSING' | 'READY' | 'FAILED';
  error: string | null;
  note: string | null;
  sizeBytes: number;
  createdAt: string;
  shared: boolean;
}

export interface CourseMaterialList {
  documents: CourseMaterial[];
  // The exact wording the trainer confirms (the server stores its hash with the consent).
  terms: { version: string; locale: string; notice: string; rights: string; share: string };
  extensions: string[];
}

const base = (courseId: string) => `/instructor/courses/${courseId}/materials`;

export async function getCourseMaterials(courseId: string, locale: string): Promise<CourseMaterialList> {
  return (await apiClient.get<CourseMaterialList>(base(courseId), { params: { locale } })).data;
}

export async function uploadCourseMaterial(courseId: string, file: File, options: { share: boolean; locale: string }): Promise<void> {
  const form = new FormData();
  form.append('rightsAttested', 'true');
  form.append('share', String(options.share));
  form.append('locale', options.locale);
  form.append('file', file);
  await apiClient.post(base(courseId), form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 });
}

export async function addCourseMaterialLink(courseId: string, url: string, options: { share: boolean; locale: string }): Promise<void> {
  await apiClient.post(`${base(courseId)}/links`, { url, rightsAttested: true, ...options });
}

export async function setCourseMaterialSharing(courseId: string, documentId: string, share: boolean, locale: string): Promise<void> {
  await apiClient.put(`${base(courseId)}/${documentId}/sharing`, { share, locale });
}

export async function deleteCourseMaterial(courseId: string, documentId: string): Promise<void> {
  await apiClient.delete(`${base(courseId)}/${documentId}`);
}
