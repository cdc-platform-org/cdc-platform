// Custom centre logo for the QR generator. Runs entirely in the browser: nothing is uploaded (no backend endpoint or body limit is
// involved). Files up to LOGO_MAX_BYTES (10 MB) are accepted; every file (PNG, JPG, WebP, SVG) is redrawn onto a canvas and kept as a
// PNG data URL of at most LOGO_MAX_SIDE px on its long edge, which (1) strips any script or metadata an SVG could carry, (2) keeps the
// PNG / SVG export self-contained and readable by print tools, (3) keeps transparency (PNG) and (4) keeps the code light however big the
// upload was. A raster logo is only ever scaled down; an SVG is vector, so it is drawn at the full LOGO_MAX_SIDE (sharp for print, even
// from a tiny viewBox). If a detailed logo makes the PNG too big, it is redrawn smaller (LOGO_FALLBACK_SIDES) instead of being refused.
// Used by QrGeneratorView.tsx; drawn by qrExportUtils.buildMicroLegoQr.

export const LOGO_ACCEPT = '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';
export const LOGO_MAX_MB = 10;
export const LOGO_MAX_BYTES = LOGO_MAX_MB * 1024 * 1024;
/** px; the badge covers ~19% of the code (~390 px of a 2048 px export), so 1024 leaves room for printing larger. */
export const LOGO_MAX_SIDE = 1024;
const LOGO_FALLBACK_SIDES = [768, 512];
/** Longest data URL drawn into the code (~2.2 MB of PNG). */
export const LOGO_MAX_DATA_URL_LENGTH = 3_000_000;
const EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'svg'];

/** Only data URLs produced by prepareLogoFile are ever drawn into the code. */
export const isSafeLogoDataUrl = (v: unknown): v is string => typeof v === 'string' && v.length < LOGO_MAX_DATA_URL_LENGTH && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v);

/** Returns an English message (wrap with tx() in the UI) or null when the file is acceptable. */
export function validateLogoFile(file: { name: string; size: number }): string | null {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (!EXTENSIONS.includes(ext)) return 'Only PNG, JPG, WebP or SVG logos are allowed.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > LOGO_MAX_BYTES) return `The logo exceeds ${LOGO_MAX_MB} MB.`;
  return null;
}

/**
 * Canvas size for a logo of natural size w x h (0 = unknown, as some browsers report for an SVG without width/height: treated as square).
 * Raster: scaled down to fit maxSide, never up. Vector: scaled to exactly maxSide on the long edge.
 */
export function logoCanvasSize(w: number, h: number, isVector: boolean, maxSide = LOGO_MAX_SIDE): { width: number; height: number } {
  const width = w > 0 ? w : maxSide;
  const height = h > 0 ? h : maxSide;
  const scale = isVector ? maxSide / Math.max(width, height) : Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);

/** Decodes the image, scales it (see logoCanvasSize) and returns it as a PNG data URL (transparency kept). */
export function prepareLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      try {
        const vector = isSvg(file);
        for (const side of [LOGO_MAX_SIDE, ...LOGO_FALLBACK_SIDES]) {
          const size = logoCanvasSize(img.naturalWidth, img.naturalHeight, vector, side);
          const canvas = document.createElement('canvas');
          canvas.width = size.width;
          canvas.height = size.height;
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Canvas is not available.');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/png');
          if (isSafeLogoDataUrl(dataUrl)) { resolve(dataUrl); return; }
        }
        throw new Error('The logo is too large.');
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The logo could not be read.')); };
    img.src = url;
  });
}
