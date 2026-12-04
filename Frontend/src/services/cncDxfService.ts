// Photo to CNC DXF API client (Backend routes/cncDxf.ts). A photo is sent for the request only; the server stores nothing.
// Preset defaults mirror Backend services/cncDxf/presets.ts (the server re-validates every field).
import apiClient from './apiClient';
import { buildZip } from '../utils/zipStore';

export type CncPreset = 'WOOD_CUT' | 'LEATHER_ACRYLIC' | 'METAL_PLASMA' | 'CNC_VCARVE';
export type CncCutShape = 'NONE' | 'RECT' | 'OVAL' | 'SILHOUETTE';
export type CncMode = 'STENCIL' | 'ENGRAVE';

export interface CncSettings {
  preset: CncPreset;
  widthMm: number;
  detail: number;
  smoothing: number;
  bridgeMm: number;
  cutShape: CncCutShape;
  offsetMm: number;
  mirror: boolean;
  minSpeckleMm2: number;
  toleranceMm: number;
}

type PresetDefaults = Omit<CncSettings, 'preset' | 'widthMm' | 'mirror'>;

/** minBridgeMm: through-cut materials never get a thinner bridge (the server applies the same floor). */
export const CNC_PRESETS: Record<CncPreset, { mode: CncMode; minBridgeMm: number; defaults: PresetDefaults }> = {
  WOOD_CUT: { mode: 'STENCIL', minBridgeMm: 2.5, defaults: { detail: 6, smoothing: 4, bridgeMm: 2.8, cutShape: 'NONE', offsetMm: 3, minSpeckleMm2: 0.3, toleranceMm: 0.05 } },
  LEATHER_ACRYLIC: { mode: 'ENGRAVE', minBridgeMm: 0.6, defaults: { detail: 6, smoothing: 4, bridgeMm: 1.2, cutShape: 'RECT', offsetMm: 3, minSpeckleMm2: 0.3, toleranceMm: 0.04 } },
  METAL_PLASMA: { mode: 'STENCIL', minBridgeMm: 2.5, defaults: { detail: 4, smoothing: 6, bridgeMm: 3, cutShape: 'NONE', offsetMm: 6, minSpeckleMm2: 4, toleranceMm: 0.15 } },
  CNC_VCARVE: { mode: 'ENGRAVE', minBridgeMm: 0.6, defaults: { detail: 5, smoothing: 5, bridgeMm: 1.2, cutShape: 'RECT', offsetMm: 6, minSpeckleMm2: 1.5, toleranceMm: 0.08 } },
};

/** Switching material loads that preset's defaults but keeps the size and the mirror choice. */
export function applyPreset(current: CncSettings, preset: CncPreset): CncSettings {
  return { ...current, preset, ...CNC_PRESETS[preset].defaults };
}

export const DEFAULT_CNC_SETTINGS: CncSettings = { preset: 'WOOD_CUT', widthMm: 150, mirror: false, ...CNC_PRESETS.WOOD_CUT.defaults };

export interface CncLayerStats { paths: number; nodes: number; lengthMm: number }

export interface CncStats {
  contours: number;
  bridges: number;
  points: number;
  rawPoints: number;
  cutLengthMm: number;
  engraveLengthMm: number;
  specksRemoved: number;
  duplicatesRemoved: number;
  joinedSegments: number;
  layers: { CUT: CncLayerStats; ENGRAVE: CncLayerStats };
}

/** Path data per CAM layer in millimetres, y up. */
export interface CncGeometry { widthMm: number; heightMm: number; cut: string; engrave: string }

export interface CncPreview {
  /** Vector preview for real access; null for the free demo, which gets `image` (a watermarked PNG) instead. */
  svg: string | null;
  image: string | null;
  geometry: CncGeometry | null;
  widthMm: number;
  heightMm: number;
  artworkWidthMm: number;
  artworkHeightMm: number;
  stats: CncStats;
  watermarked: boolean;
}

/** generate-ai when the AI drawing was made but could not be traced at these settings: no files, the stencil only. */
export interface CncAiStencilOnly { ai: true; stencilPng: string; traceError: 'TOO_COMPLEX' | 'INVALID_IMAGE' }

export function isStencilOnly(result: CncFiles | CncAiStencilOnly): result is CncAiStencilOnly {
  return 'traceError' in result;
}

export interface CncFiles {
  dxf: string;
  dxfR12: string;
  svg: string;
  previewSvg: string;
  geometry: CncGeometry;
  widthMm: number;
  heightMm: number;
  artworkWidthMm: number;
  artworkHeightMm: number;
  stats: CncStats;
  filenames: { dxf: string; dxfR12: string; svg: string };
  ai?: boolean;
  /** AI mode only: the stencil the AI drew (data URL), re-usable as the picture for free previews. */
  stencilPng?: string;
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

export async function generateCnc(photo: File, settings: CncSettings, ai: boolean): Promise<CncFiles | CncAiStencilOnly> {
  const response = await apiClient.post<{ data: CncFiles | CncAiStencilOnly }>(ai ? '/cnc-dxf/generate-ai' : '/cnc-dxf/generate', form(photo, settings, ai ? { consent: 'true' } : {}));
  return response.data.data;
}

/** Turns the AI stencil (data URL from the server) back into a File for the next previews. */
// Decoded by hand rather than fetch(dataUrl), which a strict connect-src Content-Security-Policy may refuse.
export function stencilToFile(dataUrl: string): File {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], 'ai-stencil.png', { type: 'image/png' });
}

/** The API's answer code (INVALID_IMAGE, TOO_COMPLEX, AI_UNAVAILABLE, TRIAL_NO_DOWNLOAD, ...) or null. */
export function cncErrorCode(err: unknown): string | null {
  const data = (err as { response?: { data?: { code?: string } } })?.response?.data;
  return data?.code ?? null;
}

/** Saves text as a file in the browser (the DXF is plain text, the SVG too). */
export function downloadText(content: string | Uint8Array, filename: string, mime: string): void {
  // A Uint8Array is copied into a plain ArrayBuffer-backed view so Blob accepts it under every TS lib setting.
  const part: BlobPart = typeof content === 'string' ? content : new Uint8Array(content);
  const url = URL.createObjectURL(new Blob([part], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** One .zip with DXF R2000, DXF R12, SVG and a short README (browsers often block three downloads at once). */
export function downloadCncZip(files: CncFiles, readme: string): void {
  const base = files.filenames.dxf.replace(/(-R2000)?\.dxf$/i, '');
  const zip = buildZip([
    { name: files.filenames.dxf, content: files.dxf },
    { name: files.filenames.dxfR12, content: files.dxfR12 },
    { name: files.filenames.svg, content: files.svg },
    // CRLF so Windows Notepad shows the lines.
    { name: 'README.txt', content: readme.replace(/\r?\n/g, '\r\n') },
  ]);
  downloadText(zip, `${base}.zip`, 'application/zip');
}

