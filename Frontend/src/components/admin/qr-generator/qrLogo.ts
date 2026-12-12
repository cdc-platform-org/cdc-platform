// Custom centre logo for the QR generator. Runs entirely in the browser: nothing is uploaded. Every file (PNG, JPG, WebP, SVG) is
// redrawn onto a canvas and kept as a small PNG data URL, which (1) strips any script or metadata an SVG could carry, (2) keeps the
// PNG / SVG export self-contained and (3) keeps the code light. Used by QrGeneratorView.tsx; drawn by qrExportUtils.buildMicroLegoQr.

export const LOGO_ACCEPT = '.png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml';
export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const LOGO_MAX_SIDE = 256; // px; the badge covers ~19% of the code, so this is sharp even at 2048 px
const EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'svg'];

/** Only data URLs produced by prepareLogoFile are ever drawn into the code. */
export const isSafeLogoDataUrl = (v: unknown): v is string => typeof v === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 1_500_000;

/** Returns an English message (wrap with tx() in the UI) or null when the file is acceptable. */
export function validateLogoFile(file: File): string | null {
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : '';
  if (!EXTENSIONS.includes(ext)) return 'Only PNG, JPG, WebP or SVG logos are allowed.';
  if (file.size === 0) return 'The file is empty.';
  if (file.size > LOGO_MAX_BYTES) return 'The logo exceeds 2 MB.';
  return null;
}

/** Decodes the image, scales it to fit LOGO_MAX_SIDE and returns it as a PNG data URL (transparency kept). */
export function prepareLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        // An SVG without width/height reports 0 in some browsers: treat it as square.
        const w = img.naturalWidth || LOGO_MAX_SIDE;
        const h = img.naturalHeight || LOGO_MAX_SIDE;
        const scale = Math.min(1, LOGO_MAX_SIDE / Math.max(w, h)) || 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * (img.naturalWidth ? scale : 1)));
        canvas.height = Math.max(1, Math.round(h * (img.naturalHeight ? scale : 1)));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas is not available.');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/png');
        if (!isSafeLogoDataUrl(dataUrl)) throw new Error('The logo is too large.');
        resolve(dataUrl);
      } catch (e) { reject(e); } finally { URL.revokeObjectURL(url); }
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('The logo could not be read.')); };
    img.src = url;
  });
}
