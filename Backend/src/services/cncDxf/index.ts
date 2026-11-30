/**
 * Photo to CNC DXF: the pipeline entry points.
 * Exports: InvalidImageError, vectorizeImage, vectorizeGray, aiStencilImage, AiStencilUnavailableError, toDxf, toSvg.
 * vectorizeImage(photo, params) -> VectorDrawing (mm). toDxf / toSvg write it out. Steps and rules: trace.ts, layout.ts.
 * Nothing here stores a photo: bytes live in memory for the length of one request.
 */
import sharp from 'sharp';
import { buildDrawing } from './layout';
import { cleanMask, dilateMask, fillHoles, grayToMask, groupLoops, traceLoops, type Gray, type Loop } from './trace';
import { LIMITS, type CncParams, type VectorDrawing } from './types';
import { generateImage, isAzureImageConfigured } from '../ai/azureImageService';

export { toDxf } from './dxfWriter';
export { toSvg } from './svgWriter';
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

/** Grey picture -> drawing in millimetres. */
export function vectorizeGray(gray: Gray, params: CncParams): VectorDrawing {
  const heightMm = (params.widthMm * gray.height) / gray.width;
  if (heightMm > LIMITS.heightMmMax) throw new InvalidImageError(`At this width the picture would be ${Math.round(heightMm)} mm tall (the limit is ${LIMITS.heightMmMax} mm).`);
  const area = gray.width * gray.height;
  const minInk = Math.max(3, Math.round(area * (0.00002 + (10 - params.detail) * 0.00004)));
  const raw = grayToMask(gray, params.detail);
  const mask = cleanMask(raw, minInk, Math.max(3, Math.round(minInk / 2)));
  const groups = groupLoops(traceLoops(mask));
  let silhouette: Loop | null = null;
  if (params.preset === 'LEATHER_ACRYLIC' && params.cutShape === 'SILHOUETTE') {
    // The outer edge of the whole subject: grow the ink a little, fill it in, take the biggest outline.
    const solid = fillHoles(dilateMask(mask, Math.max(2, Math.round(gray.width * 0.02))));
    silhouette = traceLoops(solid).filter((l) => l.area > 0).sort((a, b) => b.area - a.area)[0] ?? null;
  }
  return buildDrawing(groups, gray.width, gray.height, params, silhouette);
}

export async function vectorizeImage(photo: Buffer, params: CncParams, options: { preview?: boolean } = {}): Promise<VectorDrawing> {
  return vectorizeGray(await decodeGray(photo, params, !!options.preview), params);
}

const STENCIL_PROMPT = [
  'Turn this portrait photo into a clean high-contrast black-and-white stencil drawing for laser cutting.',
  'Pure black shapes on a pure white background, no grey tones, no gradients, no shading, no text.',
  'Keep the face recognisable: bold simplified shapes for eyes, brows, nose, lips, hair and the outline of the face and shoulders.',
  'Leave a thin white gap between shapes so that nothing merges. Centre the person in the frame.',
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
