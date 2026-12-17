/**
 * Photo limits, storage and model preparation for the admin AI Project Builder (routes/admin/adminProjects.ts).
 *
 * Flow for big events (up to AI_BUILDER_MAX_GALLERY photos): the browser downscales every photo (~2048 px JPEG,
 * Frontend/src/utils/downscaleImage.ts) and sends them in batches of AI_BUILDER_BATCH_PHOTOS to POST
 * /ai-builder/photos, which stores each one (uploadImage re-encodes it to WebP, max 2048 px) plus a small preview
 * copy. Then POST /ai-builder/parse gets the stored URLs and only the first few photos, which the model looks at.
 * One request never carries more than a batch, so neither the browser nor the server holds 150 originals at once.
 *
 * Preview copy: stored next to the photo as `<name>-thumb.webp` (no schema field — the name is the contract, see
 * Frontend/src/utils/projectPhotoThumb.ts). Gallery strips and admin grids load these ~20-40 KB files instead of the
 * full photos; a photo without one (older projects, a failed preview) falls back to the full URL in the browser.
 */
import crypto from 'crypto';
import sharp from 'sharp';
import type { InlineImagePart } from '../ai/aiAgentService';
import { uploadImage } from '../integrations/imageStorage';
import { BACKEND_URL, BUNNY_CDN_URL } from '../../utils/env';

/** Most photos one project (cover + gallery) can hold through the AI Builder. */
export const AI_BUILDER_MAX_GALLERY = 150;
/** Photos per upload request: the browser sends the gallery in batches of this size. */
export const AI_BUILDER_BATCH_PHOTOS = 10;
/** Most photos the legacy one-request parse accepts (all of them land in the gallery). */
export const AI_BUILDER_MAX_PHOTOS = 30;
/** Per-photo upload cap (the browser already sends ~0.5-1.5 MB after downscaling). */
export const AI_BUILDER_MAX_PHOTO_MB = 10;
/** How many photos (in the admin's order, cover first) the vision model looks at. */
export const AI_BUILDER_MODEL_PHOTOS = 8;
/** Longest edge of a photo sent to the model; plenty for reading a banner or a crowd. */
export const AI_BUILDER_MODEL_EDGE_PX = 1280;
/** Longest edge of the stored preview copy (gallery thumbnails, admin grid). */
export const AI_BUILDER_THUMB_EDGE_PX = 400;
/** Longest admin notes kept for the prompt. */
export const AI_BUILDER_MAX_NOTES_CHARS = 8000;
// Decompression-bomb guard: a 10 MB PNG can declare a huge canvas. 100 MP still covers 50-108 MP phone cameras.
const MAX_INPUT_PIXELS = 100_000_000;
const STORAGE_FOLDER = 'projects';
/** Photo types the builder accepts (the upload filter); everything else is refused, never stored as-is. */
export const PROJECT_PHOTO_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif']);
const EXTENSION: Record<string, string> = { 'image/png': '.png', 'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif' };

type UploadedFile = { buffer: Buffer; mimetype: string };

/**
 * Stores one event photo and its preview copy; returns the photo's URL. The preview is best effort: when it cannot be
 * made (undecodable image, storage hiccup) the photo is still stored and the browser shows the full photo instead.
 */
export async function storeProjectPhoto(file: UploadedFile): Promise<string> {
  const base = `project-${Date.now()}-${crypto.randomUUID()}`;
  const url = await uploadImage({ buffer: file.buffer, mimetype: file.mimetype, folderName: STORAGE_FOLDER, filename: `${base}${EXTENSION[file.mimetype.toLowerCase()] ?? '.jpg'}` });
  // Only a photo that uploadImage turned into WebP gets a preview: the browser derives the preview name from `.webp`.
  if (!url.endsWith(`${base}.webp`)) return url;
  try {
    const thumb = await sharp(file.buffer, { limitInputPixels: MAX_INPUT_PIXELS })
      .rotate()
      .resize({ width: AI_BUILDER_THUMB_EDGE_PX, height: AI_BUILDER_THUMB_EDGE_PX, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    await uploadImage({ buffer: thumb, mimetype: 'image/webp', folderName: STORAGE_FOLDER, filename: `${base}-thumb.webp` });
  } catch (err) {
    console.warn('[projectAiPhotos] preview copy skipped:', err instanceof Error ? err.message : err);
  }
  return url;
}

/**
 * True for a photo URL this server stored for projects (Bunny CDN, or the local /uploads fallback). The parse step
 * only accepts these, so a draft can never point the public showcase at an arbitrary outside image.
 */
export function isStoredProjectPhotoUrl(url: string): boolean {
  const prefixes = [`${BACKEND_URL}/uploads/${STORAGE_FOLDER}/`];
  if (BUNNY_CDN_URL) prefixes.push(`${BUNNY_CDN_URL.replace(/\/$/, '')}/${STORAGE_FOLDER}/`);
  return prefixes.some((p) => url.startsWith(p) && !url.slice(p.length).includes('/') && !url.includes('..'));
}

/**
 * Turns the first AI_BUILDER_MODEL_PHOTOS uploads into small JPEG parts for callTextModel. A photo sharp cannot
 * decode (e.g. HEIC from an iPhone) is left out of the model's view instead of failing the whole request — the
 * admin's notes and the other photos still drive the draft.
 */
export async function prepareModelImageParts(files: { buffer: Buffer }[]): Promise<InlineImagePart[]> {
  const parts: InlineImagePart[] = [];
  for (const file of files.slice(0, AI_BUILDER_MODEL_PHOTOS)) {
    try {
      const small = await sharp(file.buffer, { limitInputPixels: MAX_INPUT_PIXELS })
        .rotate() // honour EXIF orientation before the metadata is dropped
        .resize({ width: AI_BUILDER_MODEL_EDGE_PX, height: AI_BUILDER_MODEL_EDGE_PX, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80 })
        .toBuffer();
      parts.push({ mimeType: 'image/jpeg', data: small.toString('base64') });
    } catch {
      // undecodable image: skip it for the model only
    }
  }
  return parts;
}

/** Runs `task` over `items` with at most `limit` in flight, keeping the result order. */
export async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
