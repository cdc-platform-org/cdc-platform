// Photo to CNC DXF API client (Backend routes/cncDxf.ts). A photo is sent for the request only; the server stores nothing.
import apiClient from './apiClient';

export type CncPreset = 'WOOD_CUT' | 'LEATHER_ACRYLIC';
export type CncCutShape = 'RECT' | 'OVAL' | 'SILHOUETTE';

export interface CncSettings {
  preset: CncPreset;
  widthMm: number;
  detail: number;
  smoothing: number;
  bridgeMm: number;
  cutShape: CncCutShape;
}

export const DEFAULT_CNC_SETTINGS: CncSettings = { preset: 'WOOD_CUT', widthMm: 150, detail: 6, smoothing: 4, bridgeMm: 1.2, cutShape: 'RECT' };

export interface CncStats { contours: number; bridges: number; points: number; cutLengthMm: number; engraveLengthMm: number }

export interface CncPreview { svg: string; widthMm: number; heightMm: number; stats: CncStats; watermarked: boolean }

export interface CncFiles {
  dxf: string;
  svg: string;
  widthMm: number;
  heightMm: number;
  stats: CncStats;
  filenames: { dxf: string; svg: string };
  ai?: boolean;
}

function form(photo: File, settings: CncSettings, extra: Record<string, string> = {}): FormData {
  const data = new FormData();
  data.append('photo', photo);
  for (const [key, value] of Object.entries({ ...settings, ...extra })) data.append(key, String(value));
  return data;
}

export async function previewCnc(photo: File, settings: CncSettings, signal?: AbortSignal): Promise<CncPreview> {
  const response = await apiClient.post<{ data: CncPreview }>('/cnc-dxf/preview', form(photo, settings), { signal });
  return response.data.data;
}

export async function generateCnc(photo: File, settings: CncSettings, ai: boolean): Promise<CncFiles> {
  const response = await apiClient.post<{ data: CncFiles }>(ai ? '/cnc-dxf/generate-ai' : '/cnc-dxf/generate', form(photo, settings, ai ? { consent: 'true' } : {}));
  return response.data.data;
}

/** The API's answer code (INVALID_IMAGE, TOO_COMPLEX, AI_UNAVAILABLE, TRIAL_NO_DOWNLOAD, ...) or null. */
export function cncErrorCode(err: unknown): string | null {
  const data = (err as { response?: { data?: { code?: string } } })?.response?.data;
  return data?.code ?? null;
}

/** Saves text as a file in the browser (the DXF is plain text, the SVG too). */
export function downloadText(content: string, filename: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
