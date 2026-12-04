/**
 * Photo to CNC DXF: the pipeline entry points.
 * Exports: InvalidImageError, vectorizeImage, vectorizeGray, aiStencilImage, aiSketchImage, AiStencilUnavailableError, toDxf, toSvg,
 * toLayerGeometry, and from designs.ts vectorizeText / vectorizeDrawing / EmptyDesignError (the text and drawing tabs).
 * vectorizeImage(photo, params) -> VectorDrawing (mm, anchored at 0,0). toDxf (R12 / R2000) / toSvg write it out.
 * Steps and rules: trace.ts (pixels -> loops), layout.ts (CAM layers), optimize.ts (cleanup), presets.ts (materials).
 * Nothing here stores a photo: bytes live in memory for the length of one request.
 */
import sharp from 'sharp';
import { buildDrawing } from './layout';
import { cleanMask, grayToMask, groupLoops, silhouetteLoop, traceLoops, type Gray } from './trace';
import { LIMITS, type CncParams, type VectorDrawing } from './types';
import { InvalidImageError } from './errors';
import { generateImage, isAzureImageConfigured } from '../ai/azureImageService';

export { toDxf } from './dxfWriter';
export { toSvg, toLayerGeometry } from './svgWriter';
export { DrawingTooComplexError } from './layout';
export { InvalidImageError } from './errors';
export { EmptyDesignError, vectorizeText, vectorizeDrawing } from './designs';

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

/**
 * "AI sketch" (drawing tab): a text description -> clean black-and-white stencil artwork, then the normal tracing.
 * The user's words only say WHAT to draw; the style rules around them keep the result cuttable (bold connected
 * shapes, no greys). Content the provider refuses comes back as AiStencilUnavailableError.
 */
export async function aiSketchImage(description: string): Promise<Buffer> {
  if (!isAzureImageConfigured()) throw new AiStencilUnavailableError();
  const prompt = [
    'Design a simple, clean black-and-white stencil illustration for laser cutting and CNC engraving.',
    `Subject (as described by the customer, may be in Georgian or English): "${description.replace(/["\r\n]+/g, ' ').trim()}".`,
    'Style rules: bold flat pure-black shapes on a pure white background, thick even lines, no grey, no gradients, no shading,',
    'no photo realism, no text or letters unless the subject asks for them, no frame, centred with white space around it,',
    'shapes connected or clearly separated with gaps of at least the line width, suitable for cutting from plywood.',
  ].join(' ');
  const result = await generateImage({ prompt, size: '1024x1024', quality: 'low', outputFormat: 'png' });
  if (!result.success) throw new AiStencilUnavailableError(result.errorClassification === 'CONTENT_FILTER' ? 'The description was refused by the content filter.' : 'The AI service could not draw the sketch right now.');
  return result.buffer;
}
