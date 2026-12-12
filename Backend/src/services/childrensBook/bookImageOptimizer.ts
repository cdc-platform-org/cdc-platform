/**
 * Service (children's book generation).
 * Exports: BOOK_IMAGE_MAX_EDGE, BOOK_IMAGE_WEBP_QUALITY, optimizeBookIllustration, withTimeout.
 * Storage keys, cache headers and the backfill script live elsewhere
 * (bookStorageService, routes/childrensBook, scripts/optimizeBookImages.ts).
 */
import sharp from 'sharp';

// ============================================================
// Children's Book — illustration optimizer. gpt-image-2 returns 1-3 MB
// PNGs; a page only ever shows at phone/tablet/A4-print-preview size, so each
// stored illustration becomes a WebP with a bounded long edge and no
// metadata (sharp drops EXIF/ICC unless asked to keep them). The PDF builder
// re-reads these through sharp, so WebP is safe for it too.
// ============================================================

export const BOOK_IMAGE_MAX_EDGE = 1600;
export const BOOK_IMAGE_WEBP_QUALITY = 82;

export async function optimizeBookIllustration(
  input: Buffer,
  mimeType = 'image/png'
): Promise<{ buffer: Buffer; mimeType: string; ext: 'webp' | 'png' | 'jpg'; optimized: boolean }> {
  try {
    const buffer = await sharp(input)
      .rotate()
      .resize({ width: BOOK_IMAGE_MAX_EDGE, height: BOOK_IMAGE_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: BOOK_IMAGE_WEBP_QUALITY, effort: 4 })
      .toBuffer();
    // Never replace a file with a bigger one (already-small WebP inputs).
    if (buffer.length >= input.length && mimeType === 'image/webp') return { buffer: input, mimeType, ext: 'webp', optimized: false };
    return { buffer, mimeType: 'image/webp', ext: 'webp', optimized: true };
  } catch {
    // A decode problem must not cost the page: keep the original bytes.
    return { buffer: input, mimeType, ext: mimeType === 'image/jpeg' ? 'jpg' : 'png', optimized: false };
  }
}

// Rejects after `ms` so a hung provider/storage call can never freeze a
// whole book. The underlying work may keep running; callers treat the
// rejection as a failed attempt and move on.
export async function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
