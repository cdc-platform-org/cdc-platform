import apiClient from './apiClient';
import { Project, ProjectStatus, ProjectVideo } from '../types/project';

export async function getAdminProjects(): Promise<Project[]> {
  const response = await apiClient.get<{ data: Project[] }>('/admin/projects');
  return response.data.data;
}

export async function getAdminProject(id: string): Promise<Project> {
  const response = await apiClient.get<{ data: Project }>(`/admin/projects/${encodeURIComponent(id)}`);
  return response.data.data;
}

/** Same cap as Backend services/content/projectVideos.ts (PROJECT_MAX_VIDEOS). */
export const PROJECT_MAX_VIDEOS = 10;

export interface ProjectPayload {
  title: string;
  date: string;
  location?: string | null;
  shortDescription: string;
  fullContent: string;
  coverImage: string;
  galleryImages: string[];
  videos?: ProjectVideo[];
  status: ProjectStatus;
}

export async function createProject(payload: ProjectPayload): Promise<Project> {
  const response = await apiClient.post<{ data: Project }>('/admin/projects', payload);
  return response.data.data;
}

export async function updateProject(id: string, payload: Partial<ProjectPayload>): Promise<Project> {
  const response = await apiClient.put<{ data: Project }>(`/admin/projects/${encodeURIComponent(id)}`, payload);
  return response.data.data;
}

export async function deleteProject(id: string): Promise<void> {
  await apiClient.delete(`/admin/projects/${id}`);
}

// AI Vision Builder — uploads raw photos + notes, gets back a structured
// draft (title/date/location/shortDescription/fullContent) plus the
// already-uploaded coverImage/galleryImages URLs, for review before Save.
export interface AiProjectDraft {
  title: string;
  date: string;
  location: string | null;
  shortDescription: string;
  fullContent: string;
  coverImage: string;
  galleryImages: string[];
}

// Same caps as Backend/src/services/content/projectAiPhotos.ts.
export const AI_BUILDER_MAX_GALLERY = 150;
export const AI_BUILDER_BATCH_PHOTOS = 10;
export const AI_BUILDER_MODEL_PHOTOS = 8;
export const AI_BUILDER_MAX_PHOTO_MB = 10;

/** Stores one batch (at most AI_BUILDER_BATCH_PHOTOS) of already-downscaled photos; returns their URLs in order. */
export async function uploadProjectPhotoBatch(photos: File[]): Promise<string[]> {
  const formData = new FormData();
  photos.forEach((file) => formData.append('photos', file));
  const response = await apiClient.post<{ data: { urls: string[] } }>('/admin/projects/ai-builder/photos', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120 * 1000,
  });
  return response.data.data.urls;
}

/**
 * Asks the AI for a draft. `imageUrls` = the whole stored gallery (cover first); `samplePhotos` = the first few
 * photos the model looks at (sent again as files so the server never has to download its own storage).
 */
export async function parseProjectFromPhotos(imageUrls: string[], samplePhotos: File[], notes: string): Promise<AiProjectDraft> {
  const formData = new FormData();
  samplePhotos.slice(0, AI_BUILDER_MODEL_PHOTOS).forEach((file) => formData.append('photos', file));
  formData.append('imageUrls', JSON.stringify(imageUrls));
  formData.append('notes', notes);
  const response = await apiClient.post<{ data: AiProjectDraft }>('/admin/projects/ai-builder/parse', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120 * 1000,
  });
  return response.data.data;
}
