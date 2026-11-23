/**
 * Product agent — the vector bundle shipped with coloring books and sticker
 * sets: one ZIP with svg/, eps/ and pdf/ folders (+ png/ for coloring
 * pages). A ZIP because a product carries at most ~21 files (publish.ts)
 * while a 40-page book has 120 vector files.
 * Exports: buildVectorZip, VectorItem.
 */
import JSZip from 'jszip';
import { toEps, toSvg, toVectorPdf, vectorizeColor, vectorizeLineArt } from './vector';
import { PAPER, STICKER } from './specs';

export interface VectorItem {
  name: string; // file base name, no extension
  png: Buffer;
}

export async function buildVectorZip(items: VectorItem[], mode: 'lineart' | 'sticker', opts: { includePng?: boolean } = {}): Promise<Buffer> {
  const zip = new JSZip();
  for (const item of items) {
    const art = mode === 'lineart' ? await vectorizeLineArt(item.png) : await vectorizeColor(item.png, { colors: 8, cutOffsetPx: STICKER.offsetPx });
    zip.file(`svg/${item.name}.svg`, toSvg(art, item.name));
    zip.file(`eps/${item.name}.eps`, toEps(art, item.name));
    const page = mode === 'lineart' ? { wPt: PAPER.LETTER.wPt, hPt: PAPER.LETTER.hPt, marginPt: 36 } : { wPt: 216, hPt: 216, marginPt: 0 };
    zip.file(`pdf/${item.name}.pdf`, await toVectorPdf(art, page, item.name));
    if (opts.includePng) zip.file(`png/${item.name}.png`, item.png);
  }
  zip.file(
    'README.txt',
    'CDC Studio vector files\n\nsvg/ - scalable vector (Inkscape, Illustrator, Cricut Design Space, browsers)\neps/ - EPS for Illustrator / print shops\npdf/ - vector PDF, prints sharp at any size\n' +
      (opts.includePng ? 'png/ - 300 DPI raster pages\n' : '') +
      (mode === 'sticker' ? '\nThe magenta outline in each file is the cut line.\n' : '')
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
