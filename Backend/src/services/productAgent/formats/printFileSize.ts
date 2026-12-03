import { printMeasurement } from './measurements';
import { paperSize } from './specs';

/** Read the unit-bearing suffixes Studio writes on downloads, including older files. */
export function printFileSize(name: string): string | undefined {
  const stem = name.replace(/\.(?:pdf|png|jpe?g|zip)$/i, '');
  const paper = stem.match(/(?:^|[-_ ])(A4|Letter)$/i);
  if (paper) {
    const letter = paper[1].toLowerCase() === 'letter';
    return `${letter ? 'US Letter' : 'A4'} · ${paperSize(letter ? 'LETTER' : 'A4', 'en')}`;
  }

  // Modern nominal sizes can carry the actual metric template dimensions (e.g. 127 × 178 mm).
  const inch = stem.match(/(?:^|[-_ ])(\d+(?:\.\d+)?)(?:[x×](\d+(?:\.\d+)?))?in(?:[_ ](\d+(?:\.\d+)?)(?:[x×](\d+(?:\.\d+)?))?cm)?(?=$|[-_ ])/i);
  if (inch) {
    const [, width, height, cmWidth, cmHeight] = inch;
    if (cmWidth && Boolean(height) === Boolean(cmHeight)) {
      return `${[width, height].filter(Boolean).join(' × ')} in (${[cmWidth, cmHeight].filter(Boolean).join(' × ')} cm)`;
    }
    return printMeasurement('en', Number(width), height ? Number(height) : undefined);
  }

  // A ratio or pixel count alone cannot establish a physical size.
  const raster = stem.match(/(?:^|[_ ])(\d+)x(\d+)px[_ ](\d+)dpi(?=$|[_ ])/i);
  if (!raster) return undefined;
  const [, w, h, density] = raster.map(Number);
  if (!w || !h || !density) return undefined;
  const width = Number((w / density).toFixed(2));
  const height = Number((h / density).toFixed(2));
  const approximate = width !== w / density || height !== h / density;
  return `${w} × ${h} px · ${approximate ? '≈ ' : ''}${printMeasurement('en', width, height)} at ${density} DPI`;
}
