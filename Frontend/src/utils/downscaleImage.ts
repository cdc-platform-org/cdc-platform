// Shrinks a large photo in the browser before it is uploaded (Photo to CNC DXF: preview, generate, AI portrait).
// Phone photos are often 4000+ px and 8-12 MB; the server traces at most ~2000 px anyway (Backend
// services/cncDxf/index.ts resizes), so sending a 2048 px JPEG keeps every contour detail and makes the upload
// ~0.5-1 MB. The server limit (15 MB, services/cncDxf/types.ts LIMITS.maxUploadBytes) stays the real guard.

export const MAX_UPLOAD_SIDE_PX = 2048;
/** Below this size and side length the original file is sent unchanged (no needless re-encoding). */
const KEEP_BELOW_BYTES = 1.5 * 1024 * 1024;
const QUALITY = 0.9;

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
    img.src = url;
  });
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

/**
 * Returns a JPEG no larger than MAX_UPLOAD_SIDE_PX on its long side, or the original file when it is already small
 * or when the browser cannot decode it (the server then answers with its own clear error).
 * <img> applies the EXIF orientation, so a rotated phone photo stays upright.
 */
export async function downscaleImage(file: File, maxSide = MAX_UPLOAD_SIDE_PX): Promise<File> {
  if (typeof document === 'undefined') return file;
  let img: HTMLImageElement;
  try {
    img = await loadImage(file);
  } catch {
    return file;
  }
  const { naturalWidth: w, naturalHeight: h } = img;
  const longSide = Math.max(w, h);
  if (!w || !h || (longSide <= maxSide && file.size <= KEEP_BELOW_BYTES)) return file;

  const scale = Math.min(1, maxSide / longSide);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  // JPEG has no transparency: a transparent PNG gets a white background (black would read as a dark area).
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const blob = await toBlob(canvas, 'image/jpeg');
  if (!blob || blob.size >= file.size) return file;
  const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return new File([blob], `${name}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}
