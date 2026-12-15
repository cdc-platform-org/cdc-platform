// Admin uploads for the main banner and the QR generator (Backend: routes/admin/adminMediaUploads.ts). Both return a public URL.
// Limits mirror the server: images PNG/JPG/WebP up to 10 MB, videos MP4/WebM up to 100 MB. The server re-checks the file bytes.
import apiClient from './apiClient';

export type MediaKind = 'image' | 'video';

export const MEDIA_LIMITS: Record<MediaKind, { types: string[]; maxBytes: number; maxMb: number; accept: string }> = {
  image: { types: ['image/png', 'image/jpeg', 'image/webp'], maxBytes: 10 * 1024 * 1024, maxMb: 10, accept: 'image/png,image/jpeg,image/webp' },
  video: { types: ['video/mp4', 'video/webm'], maxBytes: 100 * 1024 * 1024, maxMb: 100, accept: 'video/mp4,video/webm' },
};

/** Returns an English message (wrap with at() in the UI) or null when the file is acceptable. */
export function validateMediaFile(file: File, kind: MediaKind): string | null {
  const limit = MEDIA_LIMITS[kind];
  if (!limit.types.includes(file.type)) return kind === 'image' ? 'Only PNG, JPG or WebP images are allowed.' : 'Only MP4 or WebM videos are allowed.';
  if (file.size > limit.maxBytes) return `The file exceeds ${limit.maxMb} MB.`;
  if (file.size === 0) return 'The file is empty.';
  return null;
}

export async function uploadAdminMedia(file: File, kind: MediaKind, onProgress?: (percent: number) => void): Promise<string> {
  const form = new FormData();
  form.append(kind, file);
  const { data } = await apiClient.post<{ data: { url: string } }>(`/admin/media/${kind}`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    // A 100 MB video on a slow link needs more than the default; the server enforces its own limits.
    timeout: kind === 'video' ? 15 * 60 * 1000 : 2 * 60 * 1000,
    onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); },
  });
  return data.data.url;
}
