/**
 * Photo limits and preparation for the admin AI Project Builder (routes/admin/adminProjects.ts).
 *
 * Why two numbers: an event gallery easily has 20-30 photos, but sending them all to the vision model at phone
 * resolution (3-8 MB each, base64 inline) is slow, costly and can exceed the model's per-request image/payload
 * limits. So every photo is stored for the gallery, while the model only sees the first few, downscaled.
 */
import sharp from 'sharp';
import type { InlineImagePart } from '../ai/aiAgentService';

/** Most photos one AI Builder request accepts (all of them land in the project's gallery). */
export const AI_BUILDER_MAX_PHOTOS = 30;
/** Per-photo upload cap. */
export const AI_BUILDER_MAX_PHOTO_MB = 10;
/** How many photos (in the admin's order, cover first) the vision model looks at. */
export const AI_BUILDER_MODEL_PHOTOS = 8;
/** Longest edge of a photo sent to the model; plenty for reading a banner or a crowd. */
export const AI_BUILDER_MODEL_EDGE_PX = 1280;
/** Longest admin notes kept for the prompt. */
export const AI_BUILDER_MAX_NOTES_CHARS = 8000;
// Decompression-bomb guard: a 10 MB PNG can declare a huge canvas. 100 MP still covers 50-108 MP phone cameras.
const MAX_INPUT_PIXELS = 100_000_000;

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
