// CNC studio API client for the "Text & signs" and "Drawing & AI sketch" tabs (Backend routes/cncDxf.ts, JSON bodies
// validated by Backend schemas/cncDesignSchemas.ts). The photo tab and the shared types live in cncDxfService.ts.
// The font list is cncFonts.ts.
import apiClient from './apiClient';
import type { CncAiStencilOnly, CncFiles, CncPreview, CncSettings } from './cncDxfService';
import type { CncFontId } from './cncFonts';

export { CNC_FONTS, toAsomtavruli, type CncFontId } from './cncFonts';

export type CncBacking = 0 | 3 | 5 | 8;
export type CncAttachment = 'NONE' | 'RING_TOP' | 'RING_LEFT' | 'STICK';

/** Plate, ring / stick, letter bridges and welding: the same for text and drawings. */
export interface CncFinishing {
  backingMm: CncBacking;
  attachment: CncAttachment;
  bridges: boolean;
  weld: boolean;
}

export interface CncTextDesign extends CncFinishing {
  text: string;
  fontId: CncFontId;
  sizeMm: number;
  letterSpacing: number;
  lineSpacing: number;
  align: 'left' | 'center' | 'right';
  curve: number;
}

export interface CncStroke { points: number[]; width: number; erase: boolean }

export interface CncDrawDesign extends CncFinishing {
  strokes: CncStroke[];
  widthMm: number;
  smoothing: number;
}

export const DEFAULT_FINISHING: CncFinishing = { backingMm: 0, attachment: 'NONE', bridges: true, weld: true };

export const DEFAULT_TEXT_DESIGN: CncTextDesign = {
  ...DEFAULT_FINISHING, text: 'ნინო', fontId: 'rounded', sizeMm: 40, letterSpacing: 0, lineSpacing: 1.2, align: 'center', curve: 0,
};

type DesignKind = 'text' | 'draw';
type DesignOf<K extends DesignKind> = K extends 'text' ? CncTextDesign : CncDrawDesign;

export async function previewCncDesign<K extends DesignKind>(kind: K, design: DesignOf<K>, settings: CncSettings, signal?: AbortSignal): Promise<CncPreview> {
  const response = await apiClient.post<{ data: CncPreview }>(`/cnc-dxf/${kind}/preview`, { design, settings }, { signal });
  return response.data.data;
}

export async function generateCncDesign<K extends DesignKind>(kind: K, design: DesignOf<K>, settings: CncSettings): Promise<CncFiles> {
  const response = await apiClient.post<{ data: CncFiles }>(`/cnc-dxf/${kind}/generate`, { design, settings });
  return response.data.data;
}

/** AI sketch from a description (5 credits); the stencil comes back for free re-tuning like the AI portrait. */
export async function sketchCnc(prompt: string, settings: CncSettings): Promise<CncFiles | CncAiStencilOnly> {
  const response = await apiClient.post<{ data: CncFiles | CncAiStencilOnly }>('/cnc-dxf/sketch-ai', { prompt, consent: true, settings });
  return response.data.data;
}
