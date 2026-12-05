/**
 * Photo to CNC DXF: the pipeline entry points.
 * Exports: InvalidImageError, vectorizeImage, vectorizeGray, aiStencilImage, AiStencilUnavailableError, toDxf, toSvg, toLayerGeometry, toJpg.
 * vectorizeImage(photo, params) -> VectorDrawing (mm, anchored at 0,0). toDxf (R12 / R2000) / toSvg / toJpg write it out.
 * Steps and rules: trace.ts (pixels -> loops), layout.ts (CAM layers), optimize.ts (cleanup), presets.ts (materials).
 * Nothing here stores a photo: bytes live in memory for the length of one request.
 */
import sharp from 'sharp';
import { buildDrawing } from './layout';
import { cleanMask, dilateMask, downsampleMask, fillHoles, grayToMask, groupLoops, padMask, traceLoops, type Gray, type Loop, type Mask } from './trace';
import { LIMITS, type CncParams, type VectorDrawing } from './types';
import { generateImage, isAzureImageConfigured } from '../ai/azureImageService';

export { toDxf } from './dxfWriter';
export { toSvg, toLayerGeometry } from './svgWriter';
export { toJpg } from './jpgWriter';
export { DrawingTooComplexError } from './layout';

export class InvalidImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidImageError';
  }
}

export class AiStencilUnavailableError extends Error {
  constructor(message = 'AI stencil generation is not configured.') {
    super(message);
    this.name = 'AiStencilUnavailableError';
  }
}

/** Working size (longest side, px) for a detail level; the live preview is capped so a slider drag stays quick. */
export function workingSize(detail: number, preview: boolean): number {
  const size = 220 + detail * 60;
  return preview ? Math.min(size, 560) : size;
}

async function decodeGray(photo: Buffer, params: CncParams, preview: boolean): Promise<Gray> {
  try {
    let pipeline = sharp(photo, { limitInputPixels: LIMITS.maxInputPixels, failOn: 'error' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .grayscale()
      .normalise();
    const side = workingSize(params.detail, preview);
    pipeline = pipeline.resize({ width: side, height: side, fit: 'inside' });
    if (params.smoothing > 0) pipeline = pipeline.blur(0.4 + params.smoothing * 0.2);
    const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
    if (info.width < 32 || info.height < 32) throw new InvalidImageError('The picture is too small to trace.');
    const gray = new Uint8Array(info.width * info.height);
    for (let i = 0; i < gray.length; i += 1) gray[i] = data[i * info.channels];
    return { width: info.width, height: info.height, data: gray };
  } catch (err) {
    if (err instanceof InvalidImageError) throw err;
    throw new InvalidImageError('This file is not a picture we can read (use JPG, PNG or WebP).');
  }
}

/** Largest dilation radius (in working pixels) ever run: bigger offsets dilate a coarser copy of the mask. */
const MAX_DILATE_PX = 24;

/**
 * The outer edge of the whole subject grown by `radiusPx`: dilate the ink, fill it in, take the biggest outline.
 * The mask is padded first, so the outline also grows past the picture's edge (shoulders running off the photo),
 * and a big radius works on a downsampled copy, so the work stays bounded whatever offset and width are asked.
 */
function silhouetteLoop(mask: Mask, radiusPx: number): Loop | null {
  const factor = Math.max(1, Math.ceil(radiusPx / MAX_DILATE_PX));
  const radius = Math.max(1, Math.round(radiusPx / factor));
  const pad = radius + 1;
  const solid = fillHoles(dilateMask(padMask(downsampleMask(mask, factor), pad), radius));
  const loop = traceLoops(solid).filter((l) => l.area > 0).sort((a, b) => b.area - a.area)[0];
  if (!loop) return null;
  return { area: loop.area * factor * factor, points: loop.points.map(([x, y]) => [(x - pad) * factor, (y - pad) * factor]) };
}

/** Grey picture -> drawing in millimetres. */
export function vectorizeGray(gray: Gray, params: CncParams): VectorDrawing {
  const scale = params.widthMm / gray.width; // mm per pixel
  const heightMm = gray.height * scale;
  if (heightMm > LIMITS.heightMmMax) throw new InvalidImageError(`At this width the picture would be ${Math.round(heightMm)} mm tall (the limit is ${LIMITS.heightMmMax} mm).`);
  const area = gray.width * gray.height;
  // Dust filter: the detail level sets a floor in pixels, the user's minimum area (mm²) one in real size.
  const byDetail = Math.round(area * (0.00002 + (10 - params.detail) * 0.00004));
  const bySize = Math.round(params.minSpeckleMm2 / (scale * scale));
  const minInk = Math.max(3, byDetail, bySize);
  const raw = grayToMask(gray, params.detail);
  const stats = { specks: 0 };
  const mask = cleanMask(raw, minInk, Math.max(3, Math.round(minInk / 2)), stats);
  const groups = groupLoops(traceLoops(mask));
  const silhouette = params.cutShape === 'SILHOUETTE' ? silhouetteLoop(mask, params.offsetMm / scale) : null;
  return buildDrawing(groups, gray.width, gray.height, params, silhouette, stats.specks);
}

export async function vectorizeImage(photo: Buffer, params: CncParams, options: { preview?: boolean } = {}): Promise<VectorDrawing> {
  return vectorizeGray(await decodeGray(photo, params, !!options.preview), params);
}

const STENCIL_PROMPT = [
  'Redraw this portrait photo as a clean high-contrast black-and-white vector-style portrait for laser engraving and cutting.',
  'Preserve the real likeness of this exact person: the same face shape, eye spacing and shape, eyebrows, nose, lips, jawline, hairline and hairstyle, and any glasses, beard or moles.',
  'Render facial shading as a few bold flat black shapes (posterised), not gradients. Pure black on a pure white background, no grey tones, no text, no border.',
  'Leave a thin white gap between shapes so nothing merges. Keep head and shoulders centred with a plain white background.',
].join(' ');

/**
 * "AI portrait": a vision-capable image model redraws the photo as stencil artwork, which then goes through the
 * normal tracing. Low quality is enough for a black-and-white drawing and keeps the cost near the 5-credit price.
 */
export async function aiStencilImage(photo: Buffer, mimeType: string): Promise<Buffer> {
  if (!isAzureImageConfigured()) throw new AiStencilUnavailableError();
  const result = await generateImage({ prompt: STENCIL_PROMPT, size: '1024x1024', quality: 'low', outputFormat: 'png', referenceImages: [{ buffer: photo, mimeType }] });
  if (!result.success) throw new AiStencilUnavailableError(result.errorClassification === 'CONTENT_FILTER' ? 'The picture was refused by the content filter.' : 'The AI service could not draw the stencil right now.');
  return result.buffer;
}
