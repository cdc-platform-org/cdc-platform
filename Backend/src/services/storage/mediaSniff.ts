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

export function sniffVideoMime(b: Buffer): 'video/mp4' | 'video/webm' | 'video/quicktime' | null {
  // MP4 / MOV family: bytes 4..8 are "ftyp". WebM / Matroska: EBML header 1A 45 DF A3.
  // Brand "qt  " at bytes 8..12 marks an Apple QuickTime .mov.
  if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp') return b.toString('ascii', 8, 12) === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return 'video/webm';
  return null;
}

export type DocumentMime =
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// PDF starts with "%PDF-". DOCX / PPTX / XLSX are ZIP files ("PK\x03\x04"); the first zip entries are stored with their plain
// names, so the part folder ("word/", "ppt/", "xl/") inside the first KB tells the three apart. Macro-enabled and legacy
// formats (.docm, .doc, .xls ...) have no match here and are refused.
export function sniffDocumentMime(b: Buffer): DocumentMime | null {
  if (b.length >= 5 && b.toString('ascii', 0, 5) === '%PDF-') return 'application/pdf';
  if (b.length >= 30 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    const head = b.subarray(0, 4096).toString('latin1');
    // Macro-enabled packages (.docm/.xlsm/.pptm) carry a vbaProject part and ZIP polyglots rarely start with [Content_Types].xml:
    // refuse both. This is a shallow check (first 4 KB), not a malware scan.
    if (!head.includes('[Content_Types].xml') || head.includes('vbaProject') || head.includes('macroEnabled')) return null;
    if (head.includes('word/')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (head.includes('ppt/')) return 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
    if (head.includes('xl/')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return null;
}

export type AudioKind = 'mp3' | 'wav' | 'm4a' | 'ogg';

/** MP3 (ID3 tag or an MPEG frame sync), WAV (RIFF/WAVE), M4A (MP4 "ftyp" box) and OGG ("OggS"), judged from the first bytes. */
export function sniffAudioKind(b: Buffer): AudioKind | null {
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE') return 'wav';
  if (b.length >= 4 && b.toString('ascii', 0, 4) === 'OggS') return 'ogg';
  if (b.length >= 12 && b.toString('ascii', 4, 8) === 'ftyp') return 'm4a';
  if (b.length >= 3 && b.toString('ascii', 0, 3) === 'ID3') return 'mp3';
  if (b.length >= 2 && b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'mp3';
  return null;
}
