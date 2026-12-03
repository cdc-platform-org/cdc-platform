/**
 * Card portrait processing: one uploaded picture becomes (a) a square web image for the card page and
 * (b) the ~300x300 JPEG embedded in the .vcf so the contact is saved with its photo.
 * Pure sharp work, no storage and no network (storing the web image is the route's job via imageStorage.uploadImage).
 */
import sharp from 'sharp';

export const CARD_PHOTO_DISPLAY_PX = 640;
export const CARD_PHOTO_VCARD_PX = 300;
// A 10 MB upload can still be a decompression bomb (a tiny PNG with enormous dimensions): cap the decoded pixels.
const MAX_INPUT_PIXELS = 40_000_000;

export interface ProcessedCardPhoto {
  /** Square WebP for the card page. */
  display: Buffer;
  /** Square JPEG on a white background (transparent PNGs have no alpha in a vCard) for PHOTO;ENCODING=b. */
  vcardJpeg: Buffer;
}

// The declared Content-Type of an upload is only a claim: the decoder picks the format from the bytes, so an SVG / GIF / TIFF
// sent as image/png would otherwise be rasterised. Only these decoded formats are accepted.
const ACCEPTED_FORMATS = new Set(['jpeg', 'png', 'webp']);

export class UnsupportedPhotoError extends Error {}

export async function processCardPhoto(input: Buffer): Promise<ProcessedCardPhoto> {
  const meta = await sharp(input, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).metadata();
  if (!meta.format || !ACCEPTED_FORMATS.has(meta.format)) throw new UnsupportedPhotoError('Upload a JPG, PNG or WebP photo.');
  const source = sharp(input, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).rotate(); // honour EXIF orientation
  // "attention" crops around the most salient area, which for a portrait is the face rather than the exact centre.
  const crop = (px: number) => ({ width: px, height: px, fit: 'cover' as const, position: sharp.strategy.attention });
  const [display, vcardJpeg] = await Promise.all([
    source.clone().resize(crop(CARD_PHOTO_DISPLAY_PX)).webp({ quality: 84 }).toBuffer(),
    source.clone().resize(crop(CARD_PHOTO_VCARD_PX)).flatten({ background: '#ffffff' }).jpeg({ quality: 82 }).toBuffer(),
  ]);
  return { display, vcardJpeg };
}
