/**
 * Service (storage). Exports: sniffImageMime, sniffVideoMime.
 * Checks the first bytes of an upload, because the multipart Content-Type is client-supplied and cannot be trusted.
 * Used by routes/admin/adminMediaUploads.ts (banners and the QR generator): PNG / JPEG / WebP images, MP4 / WebM videos.
 */
export function sniffImageMime(b: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function sniffVideoMime(b: Buffer): 'video/mp4' | 'video/webm' | null {
  // MP4 / MOV family: bytes 4..8 are "ftyp". WebM / Matroska: EBML header 1A 45 DF A3.
  if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}
