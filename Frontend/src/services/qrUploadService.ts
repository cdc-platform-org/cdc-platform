// File uploads for the QR generator (Backend: routes/qrUploads.ts, POST /api/qr-uploads/:kind). Returns a public URL that becomes the QR code.
// Limits mirror the server; the server re-checks the real file bytes, so this is only the quick, friendly first check.
import apiClient from './apiClient';

export type QrUploadKind = 'image' | 'document' | 'video';

export const QR_UPLOAD_LIMITS: Record<QrUploadKind, { extensions: string[]; maxBytes: number; maxMb: number; accept: string; formats: string }> = {
  image: { extensions: ['png', 'jpg', 'jpeg', 'webp'], maxBytes: 10 * 1024 * 1024, maxMb: 10, accept: '.png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp', formats: 'JPG, PNG, WebP' },
  document: { extensions: ['pdf', 'docx', 'pptx', 'xlsx'], maxBytes: 25 * 1024 * 1024, maxMb: 25, accept: '.pdf,.docx,.pptx,.xlsx', formats: 'PDF, DOCX, PPTX, XLSX' },
  video: { extensions: ['mp4', 'mov', 'webm'], maxBytes: 50 * 1024 * 1024, maxMb: 50, accept: '.mp4,.mov,.webm,video/mp4,video/quicktime,video/webm', formats: 'MP4, MOV, WebM' },
};

const TYPE_ERROR: Record<QrUploadKind, string> = {
  image: 'Only PNG, JPG or WebP images are allowed.',
  document: 'Only PDF, DOCX, PPTX or XLSX documents are allowed.',
  video: 'Only MP4, MOV or WebM videos are allowed.',
};

/** Returns an English message (wrap with tx() in the UI) or null when the file is acceptable. */
export function validateQrFile(file: File, kind: QrUploadKind): string | null {
  const limit = QR_UPLOAD_LIMITS[kind];
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (!limit.extensions.includes(ext)) return TYPE_ERROR[kind];
  if (file.size === 0) return 'The file is empty.';
  if (file.size > limit.maxBytes) return `The file exceeds ${limit.maxMb} MB.`;
  return null;
}

export async function uploadQrFile(file: File, kind: QrUploadKind, onProgress?: (percent: number) => void): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const { data } = await apiClient.post<{ data: { url: string } }>(`/qr-uploads/${kind}`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: kind === 'video' ? 10 * 60 * 1000 : 2 * 60 * 1000,
    onUploadProgress: (e) => { if (onProgress && e.total) onProgress(Math.min(100, Math.round((e.loaded / e.total) * 100))); },
  });
  return data.data.url;
}
