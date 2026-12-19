// Photos -> PDF, browser side (ImagesToPdfPanel.tsx): the quick type / size check of a picked photo and shrinking a large photo before
// it is sent. The server (Backend routes/qrUploads.ts + services/qrUploads/imagesToPdf.ts) re-checks the real bytes and builds the PDF
// at 1600 px anyway, so a 12 MB phone photo would only waste the user's mobile data and the server's memory: anything above
// SHRINK_ABOVE_BYTES is redrawn at SHRINK_MAX_EDGE_PX as a JPEG here. If shrinking fails or does not help, the original goes up.
// A photo is taken up to PDF_PICK_MAX_MB when picked; the panel checks the shrunk result against the server's per-photo limit.

export const PDF_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp';
const EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp']);
const MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MB = 1024 * 1024;
export const PDF_PICK_MAX_MB = 50;
const SHRINK_ABOVE_BYTES = 1.5 * MB;
// Above the server's 1600 px, so the server still has the last word on quality.
const SHRINK_MAX_EDGE_PX = 2400;

export type PdfImageProblem = 'type' | 'size' | 'empty';

/** A file the panel will not take: wrong type (by name or browser type; some phones send no type), empty, or over maxMb. */
export function pdfImageProblem(file: File, maxMb: number): PdfImageProblem | null {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (!EXTENSIONS.has(ext) && !MIME_TYPES.has(file.type)) return 'type';
  if (file.size === 0) return 'empty';
  if (file.size > maxMb * MB) return 'size';
  return null;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('decode'));
    img.src = url;
  });
}

/**
 * Returns what to upload for this photo. Browsers draw an <img> already turned by its EXIF orientation, and the canvas output carries
 * no EXIF, so the server never turns it a second time. Transparent areas become white (as in the server's PDF).
 */
export async function shrinkForPdf(file: File): Promise<Blob> {
  if (file.size <= SHRINK_ABOVE_BYTES || typeof document === 'undefined') return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, SHRINK_MAX_EDGE_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Upload name of a page: never the user's file name (the server ignores it anyway); only the extension of what is sent. */
export function pdfUploadName(index: number, blob: Blob): string {
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
  return `page-${String(index + 1).padStart(2, '0')}.${ext}`;
}
