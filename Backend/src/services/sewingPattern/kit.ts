/**
 * Sewing pattern studio — assembles the complete kit from a spec: SVG, tiled A4 PDF, plotter PDF, cover sheet PDF,
 * Etsy/store listing copy + graphics, one downloadable ZIP, and the ProductDraft for one-click CDC publishing.
 * Exports: buildPatternKit, kitToDraft, PatternKit.
 *
 * Stateless: the admin routes rebuild the kit from the (editable) spec on every call, so nothing has to be stored
 * between "preview", "download .zip" and "publish".
 */
import JSZip from 'jszip';
import { AGENT_CATEGORIES } from '../productAgent/categories';
import type { ProductDraft } from '../productAgent/publish';
import { buildSheetDrawing, drawingToSvg, type Drawing } from './drawing';
import { buildPatternListing, type PatternListing } from './listing';
import { buildMockups, type PatternMockups } from './mockups';
import { renderPlotterPdf, renderTiledA4Pdf } from './pdf';
import { gradePattern } from './spec';
import { renderSpecPdf } from './specSheet';
import type { Tiling } from './tiling';
import type { GradedPattern, PatternSpec } from './types';

export interface PatternKit {
  pattern: GradedPattern;
  drawing: Drawing;
  svg: string;
  a4Pdf: Buffer;
  tiling: Tiling;
  plotterPdf: Buffer;
  specPdf: Buffer;
  listing: PatternListing;
  mockups: PatternMockups;
  zip: Buffer;
  fileBase: string;
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'pattern';

export async function buildPatternKit(spec: PatternSpec): Promise<PatternKit> {
  const pattern = gradePattern(spec);
  const drawing = buildSheetDrawing(pattern);
  const svg = drawingToSvg(drawing);
  const [{ pdf: a4Pdf, tiling }, plotterPdf, specPdf] = await Promise.all([renderTiledA4Pdf(drawing, spec.title, spec.brand), renderPlotterPdf(drawing, spec.title, spec.brand), renderSpecPdf(pattern)]);
  const listing = buildPatternListing(pattern);
  const mockups = await buildMockups(pattern, drawing);
  const fileBase = slugify(`${spec.brand}-${spec.garment}-${spec.sizes[0]}-${spec.sizes[spec.sizes.length - 1]}`);
  const zip = new JSZip();
  zip.file(`${fileBase}_A4-home-print.pdf`, a4Pdf);
  zip.file(`${fileBase}_A0-copyshop-plotter.pdf`, plotterPdf);
  zip.file(`${fileBase}_graded-pattern.svg`, svg);
  zip.file(`${fileBase}_cover-sheet-and-instructions.pdf`, specPdf);
  const etsy = zip.folder('etsy-listing')!;
  etsy.file('title.txt', listing.titleEn);
  etsy.file('tags.txt', listing.tags.join('\n'));
  etsy.file('description-en.txt', listing.descriptionEn);
  etsy.file('description-ka.txt', listing.descriptionKa);
  etsy.file('price.txt', `Etsy USD ${listing.pricing.etsyUsd}\nCDC store GEL ${listing.pricing.cdcGel}\n${listing.pricing.tiers.map((t) => `${t.labelEn}: $${t.etsyUsd} / ${t.cdcGel} GEL`).join('\n')}`);
  const images = etsy.folder('images')!;
  images.file('1-cover.jpg', mockups.cover);
  images.file('2-size-chart.jpg', mockups.sizeChart);
  images.file('3-a4-print-guide.jpg', mockups.printGuide);
  images.file('4-flat-sketch.jpg', mockups.flatLay);
  zip.file('README.txt', `${spec.title}\n${spec.brand}\n\nA4: print at 100% (Actual size), check the 100 mm square, trim and tape along the numbered diamonds.\nA0: send the plotter file to a copy shop at 100%.\nSVG: the same graded pattern as editable vectors.\n`);
  return { pattern, drawing, svg, a4Pdf, tiling, plotterPdf, specPdf, listing, mockups, zip: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }), fileBase };
}

/** The pending DigitalProduct the CDC store creates from a kit (an admin still approves it). */
export function kitToDraft(kit: PatternKit): ProductDraft {
  const { listing, mockups } = kit;
  const files = [
    { buffer: kit.a4Pdf, name: `${kit.fileBase}_A4-home-print.pdf`, mimetype: 'application/pdf' },
    { buffer: kit.plotterPdf, name: `${kit.fileBase}_A0-copyshop-plotter.pdf`, mimetype: 'application/pdf' },
    { buffer: Buffer.from(kit.svg, 'utf8'), name: `${kit.fileBase}_graded-pattern.svg`, mimetype: 'image/svg+xml' },
    { buffer: kit.specPdf, name: `${kit.fileBase}_cover-sheet-and-instructions.pdf`, mimetype: 'application/pdf' },
  ];
  return {
    category: 'SEWING_PATTERN',
    titleKa: listing.titleKa,
    titleEn: listing.titleEn,
    descriptionKa: listing.descriptionKa,
    descriptionEn: listing.descriptionEn,
    priceGel: listing.pricing.cdcGel || AGENT_CATEGORIES.SEWING_PATTERN.defaultPriceGel,
    license: 'PERSONAL_USE',
    cover: mockups.cover,
    gallery: [mockups.sizeChart, mockups.printGuide, mockups.flatLay],
    files,
    etsy: {
      locale: 'en',
      cover: mockups.cover,
      gallery: [mockups.sizeChart, mockups.printGuide, mockups.flatLay],
      files: files.map((f, i) => ({ ...f, meta: { format: i === 2 ? 'SVG' : 'PDF' } })),
      texts: [listing.titleEn, ...mockups.texts],
    },
  };
}
