/**
 * Photo to CNC DXF: shared types, limits and request validation.
 * Exports: CncPreset, CutShape, CncParams, Pt, VectorPath, VectorDrawing, LAYER_CUT, LAYER_ENGRAVE, LIMITS, normalizeParams.
 * Geometry helpers live in geometry.ts, tracing in trace.ts, the two presets in layout.ts, file writers in dxfWriter.ts / svgWriter.ts.
 */
export type CncPreset = 'WOOD_CUT' | 'LEATHER_ACRYLIC';
export type CutShape = 'RECT' | 'OVAL' | 'SILHOUETTE';
export type Pt = [number, number];

export const LAYER_CUT = 'LAYER_CUT';
export const LAYER_ENGRAVE = 'LAYER_ENGRAVE';
export type Layer = typeof LAYER_CUT | typeof LAYER_ENGRAVE;

export interface CncParams {
  preset: CncPreset;
  /** Width of the artwork in millimetres; the height follows the photo's proportions. */
  widthMm: number;
  /** 1 (bold, few shapes) .. 10 (fine detail). */
  detail: number;
  /** 0 (as traced) .. 10 (very smooth lines). */
  smoothing: number;
  /** Width of a bridge that keeps an island attached in the wood preset. */
  bridgeMm: number;
  /** Outer cut line of the leather / acrylic preset. */
  cutShape: CutShape;
}

export interface VectorPath {
  layer: Layer;
  closed: boolean;
  points: Pt[];
}

export interface VectorDrawing {
  widthMm: number;
  heightMm: number;
  paths: VectorPath[];
  stats: { contours: number; bridges: number; points: number; cutLengthMm: number; engraveLengthMm: number };
}

export const LIMITS = {
  widthMm: { min: 20, max: 600 },
  heightMmMax: 900,
  bridgeMm: { min: 0.6, max: 3 },
  maxUploadBytes: 8 * 1024 * 1024,
  maxInputPixels: 40_000_000,
  /** Safety valve on the size of one drawing: a file larger than this would not open in a laser program. */
  maxPoints: 250_000,
} as const;

export const DEFAULT_PARAMS: CncParams = { preset: 'WOOD_CUT', widthMm: 150, detail: 6, smoothing: 4, bridgeMm: 1.2, cutShape: 'RECT' };

const PRESETS: readonly CncPreset[] = ['WOOD_CUT', 'LEATHER_ACRYLIC'];
const SHAPES: readonly CutShape[] = ['RECT', 'OVAL', 'SILHOUETTE'];

function num(raw: unknown, fallback: number): number | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Validates the form fields (multipart strings or JSON numbers); never trusts a client-sent size or layer. */
export function normalizeParams(raw: Record<string, unknown>): { ok: true; value: CncParams } | { ok: false; message: string } {
  const preset = raw.preset === undefined || raw.preset === '' ? DEFAULT_PARAMS.preset : String(raw.preset);
  if (!PRESETS.includes(preset as CncPreset)) return { ok: false, message: 'Unknown material preset.' };
  const cutShape = raw.cutShape === undefined || raw.cutShape === '' ? DEFAULT_PARAMS.cutShape : String(raw.cutShape);
  if (!SHAPES.includes(cutShape as CutShape)) return { ok: false, message: 'Unknown cut shape.' };
  const widthMm = num(raw.widthMm, DEFAULT_PARAMS.widthMm);
  const detail = num(raw.detail, DEFAULT_PARAMS.detail);
  const smoothing = num(raw.smoothing, DEFAULT_PARAMS.smoothing);
  const bridgeMm = num(raw.bridgeMm, DEFAULT_PARAMS.bridgeMm);
  if (widthMm === null || detail === null || smoothing === null || bridgeMm === null) return { ok: false, message: 'Size, detail, smoothing and bridge must be numbers.' };
  if (widthMm < LIMITS.widthMm.min || widthMm > LIMITS.widthMm.max) return { ok: false, message: `Width must be ${LIMITS.widthMm.min}-${LIMITS.widthMm.max} mm.` };
  if (bridgeMm < LIMITS.bridgeMm.min || bridgeMm > LIMITS.bridgeMm.max) return { ok: false, message: `Bridge must be ${LIMITS.bridgeMm.min}-${LIMITS.bridgeMm.max} mm.` };
  return {
    ok: true,
    value: {
      preset: preset as CncPreset,
      cutShape: cutShape as CutShape,
      widthMm: Math.round(widthMm * 10) / 10,
      detail: Math.min(10, Math.max(1, Math.round(detail))),
      smoothing: Math.min(10, Math.max(0, Math.round(smoothing))),
      bridgeMm: Math.round(bridgeMm * 10) / 10,
    },
  };
}
