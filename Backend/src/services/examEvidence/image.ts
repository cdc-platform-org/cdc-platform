/**
 * Exam violation evidence - the gate every uploaded picture passes before it is stored.
 * Exports: normalizeEvidenceImage.
 *
 * The browser's claim about the file (name, mime type) is ignored: the bytes must start like a JPEG AND decode as one. The
 * stored copy is a fresh JPEG made here - longest edge capped, EXIF (camera model, location) dropped, size capped - so what is
 * kept is never the candidate's original bytes. Decoding is limited to a small pixel count so a decompression bomb cannot
 * use up memory.
 */
import sharp from 'sharp';
import { EVIDENCE_MAX_BYTES, EVIDENCE_MAX_EDGE } from './policy';
import { EvidenceError } from './types';

const MAX_INPUT_PIXELS = 16_000_000; // 4000 x 4000
const QUALITY_STEPS = [60, 45, 30];

const looksLikeJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export async function normalizeEvidenceImage(input: Buffer): Promise<{ buffer: Buffer; width: number; height: number }> {
  if (!input || input.length === 0) throw new EvidenceError(400, 'NO_FRAME', 'No picture was sent.');
  if (!looksLikeJpeg(input)) throw new EvidenceError(415, 'BAD_IMAGE', 'The picture must be a JPEG.');

  try {
    for (const quality of QUALITY_STEPS) {
      // rotate() applies the EXIF orientation and the tag is gone from the output; sharp writes no other metadata by default.
      const { data, info } = await sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' })
        .rotate()
        .resize({ width: EVIDENCE_MAX_EDGE, height: EVIDENCE_MAX_EDGE, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality })
        .toBuffer({ resolveWithObject: true });
      if (data.length <= EVIDENCE_MAX_BYTES) return { buffer: data, width: info.width, height: info.height };
    }
  } catch {
    throw new EvidenceError(415, 'BAD_IMAGE', 'The picture could not be read.');
  }
  throw new EvidenceError(413, 'TOO_LARGE', 'The picture is too large.');
}
