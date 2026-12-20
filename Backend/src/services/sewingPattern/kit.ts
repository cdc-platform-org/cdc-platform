/**
 * Sewing pattern studio — assembles the complete kit from a spec: SVG, tiled A4 PDF, plotter PDF, English and Georgian
 * instruction PDFs (cover sheet + 0-to-finish guide), Etsy/store listing copy + graphics, one downloadable ZIP, and the
 * ProductDraft for one-click CDC publishing.
 * Exports: buildPatternKit, kitToDraft, PatternKit, addListingFolder, slugify.
 *
 * Stateless: the admin routes rebuild the kit from the (editable) spec on every call, so nothing has to be stored
 * between "preview", "download .zip" and "publish". The PDF-import mode (pdfImportKit.ts) reuses addListingFolder/slugify.
 */
import JSZip from 'jszip';
import { AGENT_CATEGORIES } from '../productAgent/categories';
import type { ProductDraft } from '../productAgent/publish';
import { attributionLine, resolveAttribution } from './attribution';
import { buildSheetDrawing, drawingToSvg, type Drawing } from './drawing';
import { applyContentToPattern, buildContent, mergeContent, type ContentEdits, type PatternContent } from './content';
import { guideToText } from './guide';
import { buildPatternListing, type PatternListing } from './listing';
import { chartAsText } from './sizeChart';
import { buildMockups, type PatternMockups } from './mockups';
import { renderPlotterPdf, renderTiledA4Pdf } from './pdf';
import { gradePattern } from './spec';
import { renderSpecPdf } from './specSheet';
import type { Tiling } from './tiling';
import type { GradedPattern, PatternSpec } from './types';

export interface PatternKit {
  pattern: GradedPattern;
  content: PatternContent;
  drawing: Drawing;
  svg: string;
  a4Pdf: Buffer;
  tiling: Tiling;
  plotterPdf: Buffer;
  instructionsEn: Buffer; // 100% English (Etsy buyers)
  instructionsKa: Buffer; // 100% Georgian (CDC store buyers)
  listing: PatternListing;
  mockups: PatternMockups;
  zip: Buffer;
  fileBase: string;
}

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'pattern';

/** The `etsy-listing/` folder every kit ZIP carries: title, tags, EN/KA descriptions, price ladder, images, extras. */
export function addListingFolder(zip: JSZip, listing: PatternListing, images: Record<string, Buffer>, extra: Record<string, string> = {}): void {
  const etsy = zip.folder('etsy-listing')!;
  etsy.file('title.txt', listing.titleEn);
  etsy.file('title-ka.txt', listing.titleKa);
  etsy.file('tags.txt', listing.tags.join('\n'));
  etsy.file('description-en.txt', listing.descriptionEn);
  etsy.file('description-ka.txt', listing.descriptionKa);
  for (const [name, text] of Object.entries(extra)) etsy.file(name, text);
  etsy.file('price.txt', `Etsy USD ${listing.pricing.etsyUsd}\nCDC store GEL ${listing.pricing.cdcGel}\n${listing.pricing.tiers.map((t) => `${t.labelEn}: $${t.etsyUsd} / ${t.cdcGel} GEL`).join('\n')}`);
  const folder = etsy.folder('images')!;
  for (const [name, buf] of Object.entries(images)) folder.file(name, buf);
}

export async function buildPatternKit(inputSpec: PatternSpec, edits?: ContentEdits | null): Promise<PatternKit> {
  // Draft from the engine, the admin's edits laid over it, and only then everything is rendered from the merged content.
  const base = gradePattern(inputSpec);
  const content = mergeContent(buildContent(base), edits);
  const pattern = applyContentToPattern(base, content);
  const spec = pattern.spec;
  const credit = resolveAttribution(spec.attribution);
  const drawing = buildSheetDrawing(pattern, undefined, content.sizeChart); // A0 sheet + SVG: size chart in the header block
  const a4Drawing = buildSheetDrawing(pattern); // A4 tiles: no chart in the drawing (it is on the assembly sheet instead)
  const svg = drawingToSvg(drawing);
  const [{ pdf: a4Pdf, tiling }, plotterPdf, instructionsEn, instructionsKa] = await Promise.all([
    renderTiledA4Pdf(a4Drawing, spec.title, spec.brand, content.sizeChart, credit),
    renderPlotterPdf(drawing, spec.title, spec.brand, credit),
    renderSpecPdf(pattern, content, 'en'),
    renderSpecPdf(pattern, content, 'ka'),
  ]);
  const defaults = buildPatternListing(pattern);
  const listing: PatternListing = {
    ...defaults,
    titleEn: content.listing.titleEn,
    titleKa: content.listing.titleKa,
    tags: content.listing.tags,
    descriptionEn: content.listing.descriptionEn,
    descriptionKa: content.listing.descriptionKa,
    pricing: { ...defaults.pricing, cdcGel: content.listing.priceGel, etsyUsd: content.listing.etsyUsd, tiers: defaults.pricing.tiers.map((t, i) => (i === 0 ? { ...t, cdcGel: content.listing.priceGel, etsyUsd: content.listing.etsyUsd } : t)) },
  };
  const mockups = await buildMockups(pattern, a4Drawing, content.sizeChart);
  const fileBase = slugify(`${spec.brand}-${spec.garment}-${spec.sizes[0]}-${spec.sizes[spec.sizes.length - 1]}`);
  const zip = new JSZip();
  zip.file(`${fileBase}_A4-home-print.pdf`, a4Pdf);
  zip.file(`${fileBase}_A0-copyshop-plotter.pdf`, plotterPdf);
  zip.file(`${fileBase}_graded-pattern.svg`, svg);
  zip.file(`${fileBase}_instructions-EN.pdf`, instructionsEn);
  zip.file(`${fileBase}_instructions-KA.pdf`, instructionsKa);
  addListingFolder(
    zip,
    listing,
    { '1-cover.jpg': mockups.cover, '2-size-chart.jpg': mockups.sizeChart, '3-a4-print-guide.jpg': mockups.printGuide, '4-flat-sketch.jpg': mockups.flatLay },
    { 'size-chart.txt': chartAsText(content.sizeChart), 'sewing-guide-en.txt': guideToText(content.guide, 'en', spec.title), 'sewing-guide-ka.txt': guideToText(content.guide, 'ka', spec.title) },
  );
  zip.file(
    'README.txt',
    `${spec.title}\n${spec.brand}\n${attributionLine(credit, 'tile')}\n\nA4: print at 100% (Actual size), check the 100 mm square, trim and tape along the numbered diamonds.\nA0: send the plotter file to a copy shop at 100%.\nSVG: the same graded pattern as editable vectors.\ninstructions-EN.pdf: cover sheet, size chart and the 0-to-finish sewing guide in English.\ninstructions-KA.pdf: the same in Georgian (ქართული ინსტრუქცია).\n`,
  );
  return { pattern, content, drawing, svg, a4Pdf, tiling, plotterPdf, instructionsEn, instructionsKa, listing, mockups, zip: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }), fileBase };
}

/** The pending DigitalProduct the CDC store creates from a kit (an admin still approves it). */
export function kitToDraft(kit: PatternKit): ProductDraft {
  const { listing, mockups } = kit;
  const pdf = (buffer: Buffer, suffix: string) => ({ buffer, name: `${kit.fileBase}_${suffix}`, mimetype: 'application/pdf' });
  const a4 = pdf(kit.a4Pdf, 'A4-home-print.pdf');
  const plotter = pdf(kit.plotterPdf, 'A0-copyshop-plotter.pdf');
  const svg = { buffer: Buffer.from(kit.svg, 'utf8'), name: `${kit.fileBase}_graded-pattern.svg`, mimetype: 'image/svg+xml' };
  const ka = pdf(kit.instructionsKa, 'instructions-KA.pdf');
  const en = pdf(kit.instructionsEn, 'instructions-EN.pdf');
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
    // CDC store buyers get both instruction languages; the Etsy stream gets the English one only.
    files: [a4, plotter, svg, ka, en],
    etsy: {
      locale: 'en',
      cover: mockups.cover,
      gallery: [mockups.sizeChart, mockups.printGuide, mockups.flatLay],
      files: [a4, plotter, svg, en].map((f) => ({ ...f, meta: { format: f.mimetype === 'image/svg+xml' ? 'SVG' : 'PDF' } })),
      texts: [listing.titleEn, ...mockups.texts],
    },
  };
}
