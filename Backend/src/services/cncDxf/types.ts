/**
 * Photo to CNC DXF: shared types, limits and request validation.
 * Exports: CncPreset, CutShape, CncParams, Pt, VectorPath, VectorDrawing, CamStats, LAYER_CUT, LAYER_ENGRAVE,
 * LAYER_ENGRAVE_LINE, LAYER_COLORS, LIMITS, DEFAULT_PARAMS, normalizeParams.
 * The four material presets and their defaults live in presets.ts; geometry in geometry.ts, tracing in trace.ts,
 * the CAM layout in layout.ts, cleanup in optimize.ts, file writers in dxfWriter.ts / svgWriter.ts.
 */
import { PRESET_IDS, presetProfile, type CamMode, type CncPreset } from './presets';

export type { CncPreset, CamMode } from './presets';
/** Outer cut contour: none, a rounded rectangle, an oval, or the subject's own outline grown by offsetMm. */
export type CutShape = 'NONE' | 'RECT' | 'OVAL' | 'SILHOUETTE';
export type Pt = [number, number];

// Standard CAM layer names and colours (LightBurn / RDWorks / VCarve pick the operation by layer or colour).
export const LAYER_CUT = 'CUT';
export const LAYER_ENGRAVE = 'ENGRAVE';
/** Single-pass centre lines (strokes thinner than a laser line): LightBurn sets such a layer to Line, ENGRAVE to Fill. */
export const LAYER_ENGRAVE_LINE = 'ENGRAVE_LINE';
export type Layer = typeof LAYER_CUT | typeof LAYER_ENGRAVE | typeof LAYER_ENGRAVE_LINE;
export const LAYER_COLORS: Record<Layer, { hex: string; rgb: number; aci: number }> = {
  CUT: { hex: '#FF0000', rgb: 0xff0000, aci: 1 },
  ENGRAVE: { hex: '#0000FF', rgb: 0x0000ff, aci: 5 },
  ENGRAVE_LINE: { hex: '#00FFFF', rgb: 0x00ffff, aci: 4 },
};

export interface CncParams {
  preset: CncPreset;
  /** Width of the artwork in millimetres; the height follows the photo's proportions. */
  widthMm: number;
  /** 1 (bold, few shapes) .. 10 (fine detail). */
  detail: number;
  /** 0 (as traced) .. 10 (very smooth lines). */
  smoothing: number;
  /** Width of a bridge that keeps an island attached in the stencil presets. */
  bridgeMm: number;
  cutShape: CutShape;
  /** Distance of the outer cut contour from the artwork (medallions, keychains, stands). */
  offsetMm: number;
  /** Flip left-right (rear-engraved acrylic, leather stamps). */
  mirror: boolean;
  /** Dust filter: ink specks and shapes smaller than this area (mm²) are dropped. */
  minSpeckleMm2: number;
  /** Node optimisation: Ramer-Douglas-Peucker tolerance in mm (larger = fewer nodes). */
  toleranceMm: number;
  /**
   * Overrides the preset's CAM mode. Left out = the preset's own (wood and plasma cut every shape through, leather and
   * V-carve engrave). The portrait tab sends ENGRAVE for wood: a laser wood portrait cuts one outline and burns the face.
   */
  mode?: CamMode;
  /**
   * Photos in ENGRAVE mode: strokes thinner than the laser line are written as ONE centre line on ENGRAVE_LINE instead
   * of a double outline. Default on; false keeps every shape as a filled outline.
   */
  strokes?: boolean;
}

export interface VectorPath {
  layer: Layer;
  closed: boolean;
  points: Pt[];
}

export interface LayerStats { paths: number; nodes: number; lengthMm: number }

export interface CamStats {
  contours: number;
  bridges: number;
  /** Nodes written to the file, and the pixel-staircase nodes they replace (node optimisation). */
  points: number;
  rawPoints: number;
  cutLengthMm: number;
  engraveLengthMm: number;
  specksRemoved: number;
  duplicatesRemoved: number;
  joinedSegments: number;
  layers: Record<Layer, LayerStats>;
}

export interface VectorDrawing {
  /** Overall size of everything in the file (artwork + outer cut), anchored at (0,0). */
  widthMm: number;
  heightMm: number;
  /** Size of the traced artwork itself (the width the user asked for). */
  artworkWidthMm: number;
  artworkHeightMm: number;
  paths: VectorPath[];
  stats: CamStats;
}

export const LIMITS = {
  widthMm: { min: 20, max: 600 },
  heightMmMax: 900,
  bridgeMm: { min: 0.6, max: 5 },
  offsetMm: { min: 0.5, max: 30 },
  minSpeckleMm2: { min: 0, max: 25 },
  toleranceMm: { min: 0.01, max: 0.5 },
  // 15 MB: phone photos are often 8-12 MB; the studio also downscales to 2048 px before sending (utils/downscaleImage.ts).
  maxUploadBytes: 15 * 1024 * 1024,
  maxInputPixels: 40_000_000,
  /** Safety valve on the size of one drawing: a file larger than this would not open in a laser program. */
  maxPoints: 250_000,
} as const;

export const DEFAULT_PARAMS: CncParams = { preset: 'WOOD_CUT', widthMm: 150, ...presetProfile('WOOD_CUT').defaults, mirror: false };

const SHAPES: readonly CutShape[] = ['NONE', 'RECT', 'OVAL', 'SILHOUETTE'];

function num(raw: unknown, fallback: number): number | null {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) ? value : null;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Validates the form fields (multipart strings or JSON numbers); never trusts a client-sent size or layer.
 * A field that is left out takes the chosen preset's default.
 */
export function normalizeParams(raw: Record<string, unknown>): { ok: true; value: CncParams } | { ok: false; message: string } {
  const preset = raw.preset === undefined || raw.preset === '' ? DEFAULT_PARAMS.preset : String(raw.preset);
  if (!PRESET_IDS.includes(preset as CncPreset)) return { ok: false, message: 'Unknown material preset.' };
  const profile = presetProfile(preset as CncPreset);
  const d = profile.defaults;
  const cutShape = raw.cutShape === undefined || raw.cutShape === '' ? d.cutShape : String(raw.cutShape);
  if (!SHAPES.includes(cutShape as CutShape)) return { ok: false, message: 'Unknown cut shape.' };
  const modeRaw = raw.mode === undefined || raw.mode === '' ? '' : String(raw.mode);
  if (modeRaw !== '' && modeRaw !== 'STENCIL' && modeRaw !== 'ENGRAVE') return { ok: false, message: 'Unknown CAM mode.' };
  const mirrorRaw = raw.mirror === undefined || raw.mirror === '' ? 'false' : String(raw.mirror);
  if (mirrorRaw !== 'true' && mirrorRaw !== 'false') return { ok: false, message: 'Mirror must be true or false.' };
  const widthMm = num(raw.widthMm, DEFAULT_PARAMS.widthMm);
  const detail = num(raw.detail, d.detail);
  const smoothing = num(raw.smoothing, d.smoothing);
  const bridgeMm = num(raw.bridgeMm, d.bridgeMm);
  const offsetMm = num(raw.offsetMm, d.offsetMm);
  const minSpeckleMm2 = num(raw.minSpeckleMm2, d.minSpeckleMm2);
  const toleranceMm = num(raw.toleranceMm, d.toleranceMm);
  if ([widthMm, detail, smoothing, bridgeMm, offsetMm, minSpeckleMm2, toleranceMm].some((v) => v === null)) return { ok: false, message: 'Size, detail, smoothing, bridge, offset, dust filter and tolerance must be numbers.' };
  const inRange = (v: number, r: { min: number; max: number }) => v >= r.min && v <= r.max;
  if (!inRange(widthMm!, LIMITS.widthMm)) return { ok: false, message: `Width must be ${LIMITS.widthMm.min}-${LIMITS.widthMm.max} mm.` };
  if (!inRange(bridgeMm!, LIMITS.bridgeMm)) return { ok: false, message: `Bridge must be ${LIMITS.bridgeMm.min}-${LIMITS.bridgeMm.max} mm.` };
  if (!inRange(offsetMm!, LIMITS.offsetMm)) return { ok: false, message: `Offset must be ${LIMITS.offsetMm.min}-${LIMITS.offsetMm.max} mm.` };
  if (!inRange(minSpeckleMm2!, LIMITS.minSpeckleMm2)) return { ok: false, message: `Dust filter must be ${LIMITS.minSpeckleMm2.min}-${LIMITS.minSpeckleMm2.max} mm².` };
  if (!inRange(toleranceMm!, LIMITS.toleranceMm)) return { ok: false, message: `Tolerance must be ${LIMITS.toleranceMm.min}-${LIMITS.toleranceMm.max} mm.` };
  return {
    ok: true,
    value: {
      preset: preset as CncPreset,
      cutShape: cutShape as CutShape,
      widthMm: round1(widthMm!),
      detail: Math.min(10, Math.max(1, Math.round(detail!))),
      smoothing: Math.min(10, Math.max(0, Math.round(smoothing!))),
      // Never thinner than the material survives (presets.ts minBridgeMm), whatever the form sent.
      bridgeMm: round1(Math.max(bridgeMm!, profile.minBridgeMm)),
      offsetMm: round1(offsetMm!),
      mirror: mirrorRaw === 'true',
      minSpeckleMm2: Math.round(minSpeckleMm2! * 100) / 100,
      toleranceMm: Math.round(toleranceMm! * 1000) / 1000,
      ...(modeRaw ? { mode: modeRaw as CamMode } : {}),
    },
  };
}
