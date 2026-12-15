/**
 * Photo to CNC DXF: the pipeline entry points.
 * Exports: InvalidImageError, vectorizeImage, vectorizeGray, aiStencilImage, aiSketchImage, AiStencilUnavailableError, toDxf, toSvg,
 * toLayerGeometry, toJpg, and from designs.ts vectorizeText / vectorizeDrawing / EmptyDesignError (the text and drawing tabs).
 * vectorizeImage(photo, params) -> VectorDrawing (mm, anchored at 0,0). toDxf (R12 / R2000) / toSvg / toJpg write it out.
 * Steps and rules: trace.ts (pixels -> loops), layout.ts (CAM layers), optimize.ts (cleanup), presets.ts (materials).
 * Nothing here stores a photo: bytes live in memory for the length of one request.
 */
import sharp from 'sharp';
import { buildDrawing } from './layout';
import { cleanMask, groupLoops, otsu, silhouetteLoop, traceLoops, type Gray } from './trace';
import { graphicToMask, looksLikePhoto, photoToMask, subjectMask } from './photoStencil';
import { LIMITS, type CncParams, type VectorDrawing } from './types';
import { presetProfile } from './presets';
import { splitStrokes } from './strokes';
import { InvalidImageError } from './errors';
import { generateImage, isAzureImageConfigured } from '../ai/azureImageService';

export { toDxf } from './dxfWriter';
export { toSvg, toLayerGeometry } from './svgWriter';
export { toJpg } from './jpgWriter';
export { DrawingTooComplexError } from './layout';
export { InvalidImageError } from './errors';
export { EmptyDesignError, vectorizeText, vectorizeDrawing } from './designs';

export class AiStencilUnavailableError extends Error {
  constructor(message = 'AI stencil generation is not configured.') {
    super(message);
    this.name = 'AiStencilUnavailableError';
  }
}

/**
 * Working size (longest side, px) for a detail level; the live preview is capped so a slider drag stays quick.
 * Photos are worked larger: the stencil filter needs room for eyes and glasses (photoStencil.ts).
 */
export function workingSize(detail: number, preview: boolean, photo = false): number {
  const size = photo ? 640 + detail * 50 : 220 + detail * 60;
  return preview ? Math.min(size, photo ? 760 : 560) : size;
}

/** What is traced: a photo (stencil filter) or a black-and-white graphic (logo, drawing, AI stencil). */
export type ArtworkKind = 'auto' | 'photo' | 'graphic';
/** `subject`: the same picture without local-contrast equalisation or blur, so paper white stays paper white (silhouette). */
export interface DecodedArtwork { gray: Gray; photo: boolean; subject?: Gray }

async function decodeGray(photo: Buffer, params: CncParams, preview: boolean, kind: ArtworkKind): Promise<DecodedArtwork> {
  const read = async (side: number, equalise: boolean, blur = true): Promise<Gray> => {
    let pipeline = sharp(photo, { limitInputPixels: LIMITS.maxInputPixels, failOn: 'error' })
      .rotate()
      .flatten({ background: '#ffffff' })
      .grayscale()
      .normalise()
      .resize({ width: side, height: side, fit: 'inside' });
    // Local contrast (CLAHE) for photos: a shadowed half of the face keeps its features.
    if (equalise) pipeline = pipeline.clahe({ width: Math.max(8, Math.round(side / 8)), height: Math.max(8, Math.round(side / 8)), maxSlope: 2 });
    else if (blur && params.smoothing > 0 && kind !== 'graphic') pipeline = pipeline.blur(0.4 + params.smoothing * 0.2);
    const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
    if (info.width < 32 || info.height < 32) throw new InvalidImageError('The picture is too small to trace.');
    const gray = new Uint8Array(info.width * info.height);
    for (let i = 0; i < gray.length; i += 1) gray[i] = data[i * info.channels];
    return { width: info.width, height: info.height, data: gray };
  };
  try {
    const first = await read(workingSize(params.detail, preview), false);
    const isPhoto = kind === 'photo' || (kind === 'auto' && looksLikePhoto(first));
    if (!isPhoto) return { gray: first, photo: false };
    const side = workingSize(params.detail, preview, true);
    const gray = await read(side, true);
    // Only the silhouette outline needs the paper-white copy, so it is read only then.
    return { gray, photo: true, subject: params.cutShape === 'SILHOUETTE' ? await read(side, false, false) : undefined };
  } catch (err) {
    if (err instanceof InvalidImageError) throw err;
    throw new InvalidImageError('This file is not a picture we can read (use JPG, PNG or WebP).');
  }
}

/**
 * Grey picture -> drawing in millimetres. Photos go through the stencil filter, graphics through one global level;
 * both come back supersampled x2 (photoStencil.ts), so all sizes below are taken from the mask.
 */
export function vectorizeGray(gray: Gray, params: CncParams, photo = false, subject?: Gray): VectorDrawing {
  // Masks come back at twice the grey picture's resolution.
  const scale = params.widthMm / (gray.width * 2); // mm per mask pixel
  const minLinePx = presetProfile(params.preset).minFeatureMm / scale + 1;
  const mask0 = photo ? photoToMask(gray, params.detail, { smoothing: params.smoothing, minLinePx }) : graphicToMask(gray, otsu(gray.data));
  const heightMm = mask0.height * scale;
  if (heightMm > LIMITS.heightMmMax) throw new InvalidImageError(`At this width the picture would be ${Math.round(heightMm)} mm tall (the limit is ${LIMITS.heightMmMax} mm).`);
  const area = mask0.width * mask0.height;
  // Dust filter: the detail level sets a floor in pixels, the user's minimum area (mm²) one in real size.
  // (Photos keep thinner things: their fine lines are already widened to the machine's minimum by the filter.)
  const byDetail = Math.round(area * (photo ? 0.000004 + (10 - params.detail) * 0.000008 : 0.00002 + (10 - params.detail) * 0.00004));
  const bySize = Math.round(params.minSpeckleMm2 / (scale * scale));
  const minInk = Math.max(6, byDetail, bySize);
  const stats = { specks: 0 };
  const mask = cleanMask(mask0, minInk, Math.max(6, Math.round(minInk / 2)), stats);
  // Photo + ENGRAVE: strokes up to ~2 mm wide (hair, glasses, folds) become single centre lines, the rest stays filled outlines.
  const engraving = (params.mode ?? presetProfile(params.preset).mode) === 'ENGRAVE';
  const split = photo && engraving && params.strokes !== false ? splitStrokes(mask, Math.max(2, presetProfile(params.preset).minFeatureMm * 3) / scale, Math.max(6, byDetail)) : null;
  const groups = groupLoops(traceLoops(split ? split.fill : mask));
  // A photo with a whitened background is outlined by the person (the real silhouette of hair and shoulders); the outline
  // of the ink alone follows the dark patches and ends inside the face. No white background = the ink outline.
  const person = photo && subject && params.cutShape === 'SILHOUETTE' && subject.width * 2 === mask.width && subject.height * 2 === mask.height ? subjectMask(subject) : null;
  const silhouette = params.cutShape === 'SILHOUETTE' ? silhouetteLoop(person ?? mask, params.offsetMm / scale) : null;
  return buildDrawing(groups, mask.width, mask.height, params, silhouette, stats.specks, split ? { strokeLines: split.lines } : {});
}

/** kind: 'auto' tells a photo from a black-and-white graphic itself; AI stencils pass 'graphic'. */
export async function vectorizeImage(photo: Buffer, params: CncParams, options: { preview?: boolean; kind?: ArtworkKind } = {}): Promise<VectorDrawing> {
  const decoded = await decodeGray(photo, params, !!options.preview, options.kind ?? 'auto');
  return vectorizeGray(decoded.gray, params, decoded.photo, decoded.subject);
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
