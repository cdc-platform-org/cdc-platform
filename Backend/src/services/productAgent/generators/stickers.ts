/**
 * Product agent — die-cut sticker sheets: 8–12 stickers as transparent
 * PNGs (3 × 3 in, 300 DPI) plus printable sheets (Letter + A4) with a white
 * offset and magenta cut line.
 * Exports: generateStickerSheet.
 *
 * Each sticker is drawn separately on plain white (medium quality, 1024 px)
 * and cut out in code; layout and cut lines: formats/stickerSheet.ts.
 */
import sharp from 'sharp';
import { z } from 'zod';
import { writeJson } from '../ai';
import { cutOut } from './pod';
import { composeDescription } from '../listingText';
import { renderPdfPages } from '../files';
import { flatLayMockup } from '../mockups';
import { themeNotes } from '../themes';
import { DraftFile } from '../publish';
import { printMeasurement } from '../formats/measurements';
import { DPI, PAPER, paperSize, STICKER } from '../formats/specs';
import { placeOnCanvas } from '../formats/transparent';
import { buildStickerSheetPdf, dieCut } from '../formats/stickerSheet';
import { buildVectorZip } from '../formats/vectorPack';
import { listingCover, sizeGuideInfographic, sizeGuidePdf, textureCloseUp } from '../formats/sizeGuide';
import { finishEtsyAssets } from '../formats/etsyAssets';
import { Generator, slug } from './shared';

const briefSchema = z.object({
  nameKa: z.string().min(3).max(80),
  nameEn: z.string().min(3).max(80),
  introKa: z.string().min(40).max(600),
  introEn: z.string().min(40).max(600),
  style: z.string().min(10).max(400),
  stickers: z.array(z.object({ nameEn: z.string().min(2).max(50), prompt: z.string().min(15).max(500) })).min(8).max(12),
});

const SYSTEM = `You are the art director of CDC Studio. Design ONE cohesive die-cut sticker set of 8 to 12 stickers on one theme.
Same style, outline weight and palette for all; each sticker a single simple object or character with a clear silhouette (good for die cutting). No text or letters in the art. Never a named artist, brand, franchise or copyrighted character.
Georgian text must be natural Georgian. introKa/introEn: 2 sentences (planners, laptops, journals, crafts).
Return JSON {"nameKa","nameEn","introKa","introEn","style","stickers":[{"nameEn","prompt"}]}.`;

const HOW_TO = {
  ka: ['დაბეჭდეთ ფურცელი 100%-ით (მასშტაბის გარეშე) სტიკერის ქაღალდზე.', 'მოჭერით ვარდისფერი ხაზის გასწვრივ — ხელით ან საჭრელი აპარატით (Cricut, Silhouette).', 'ცალკეული PNG ფაილები გამოიყენეთ საკუთარი განლაგებისთვის ან ციფრული პლანერისთვის.'],
  en: ['Print the sheet at 100% (no scaling) on sticker paper.', 'Cut along the magenta line by hand or with a cutting machine (Cricut, Silhouette).', 'Use the single PNGs for your own layouts or digital planners.'],
};

export const generateStickerSheet: Generator = async (ctx) => {
  const brief = await writeJson(ctx.cost, SYSTEM, `Theme: ${ctx.theme.theme}.\n${themeNotes(ctx.theme) || ''}`, briefSchema);
  const singles: Buffer[] = [];
  const cuts: Buffer[] = [];
  const files: DraftFile[] = [];
  const sideIn = STICKER.sizePx / DPI;
  const stickerSize = (lang: 'ka' | 'en') => printMeasurement(lang, sideIn, sideIn);
  const fileSize = printMeasurement('en', sideIn).replace(' (', '_').replace(/[ )]/g, '');
  for (let i = 0; i < brief.stickers.length; i++) {
    const s = brief.stickers[i];
    const cut = await cutOut(ctx, `Die-cut sticker illustration: ${s.prompt}. ${brief.style}. Single object, thick clean outline, flat colours, isolated on a plain flat pure white background with empty margins, no shadow, no text.`, 'sticker', '1024x1024', 'medium');
    const png = await placeOnCanvas(cut, STICKER.sizePx, STICKER.sizePx, 0.94);
    singles.push(png);
    cuts.push(await dieCut(png));
    files.push({ buffer: png, name: `sticker-${String(i + 1).padStart(2, '0')}-${slug(s.nameEn)}_${fileSize}_${DPI}dpi.png`, mimetype: 'image/png' });
  }
  const letter = await buildStickerSheetPdf(cuts, 'LETTER', brief.nameEn);
  const a4 = await buildStickerSheetPdf(cuts, 'A4', brief.nameEn);
  files.unshift({ buffer: a4, name: `${slug(brief.nameEn)}_sticker-sheet_A4.pdf`, mimetype: 'application/pdf' });
  files.unshift({ buffer: letter, name: `${slug(brief.nameEn)}_sticker-sheet_Letter.pdf`, mimetype: 'application/pdf' });
  const guide = await sizeGuidePdf(brief.nameEn, [
    { label: 'Sticker PNG', pixels: `${STICKER.sizePx} × ${STICKER.sizePx} px`, sizesKa: `${stickerSize('ka')} · გამჭვირვალე · ${singles.length} ცალი`, sizesEn: `${stickerSize('en')} · transparent · ${singles.length} stickers` },
    ...(['LETTER', 'A4'] as const).map(key => ({
      label: `Sheet ${PAPER[key].id}`,
      pixels: '—',
      sizesKa: `${paperSize(key, 'ka')} · სტიკერისთვის გამოყოფილი ადგილი: ${printMeasurement('ka', STICKER.printSizeIn, STICKER.printSizeIn)}`,
      sizesEn: `${paperSize(key, 'en')} · sticker space: ${printMeasurement('en', STICKER.printSizeIn, STICKER.printSizeIn)}`,
    })),
  ], HOW_TO);
  files.push({ buffer: guide, name: 'size-guide.pdf', mimetype: 'application/pdf' });
  // Each sticker traced to SVG / EPS / vector PDF, with the cut line as a magenta path.
  const vectors = await buildVectorZip(singles.map((png, i) => ({ name: `sticker-${String(i + 1).padStart(2, '0')}-${slug(brief.stickers[i].nameEn)}`, png })), 'sticker');
  files.push({ buffer: vectors, name: `${slug(brief.nameEn)}_vector-svg-eps-pdf.zip`, mimetype: 'application/zip' });

  const [sheetPage] = await renderPdfPages(letter, 1, 1100);
  const flats = await Promise.all(cuts.slice(0, 3).map((c) => sharp(c).flatten({ background: '#ffffff' }).png().toBuffer()));
  const cover = await listingCover(flats, brief.nameKa, `${singles.length} die-cut stickers · PNG + Letter/A4 PDF`, '#eef3f1');
  const gallery = [
    await flatLayMockup(ctx.cost, [sheetPage]),
    await listingCover(await Promise.all(cuts.slice(3, 6).map((c) => sharp(c).flatten({ background: '#ffffff' }).png().toBuffer())), brief.nameEn, 'Transparent PNG, 300 DPI', '#f6f1ea'),
    await textureCloseUp(flats[0]),
    await sizeGuideInfographic(guide),
  ];
  const etsy = await finishEtsyAssets({
    title: brief.nameEn,
    mockups: [gallery[0], gallery[1], gallery[2]],
    badge: 'Transparent PNG • Printable Sheets • Instant Download',
    sizes: [`${singles.length} stickers, ${stickerSize('en')} PNG (300 DPI)`, 'Sticker sheets: US Letter + A4', 'Cut line included (magenta)', 'SVG, EPS and vector PDF'],
    sizeRows: [
      { format: 'Sticker PNG', dimensions: `${STICKER.sizePx} × ${STICKER.sizePx} px · ${stickerSize('en')} · 300 DPI`, usage: 'Digital planners, GoodNotes, Cricut Print Then Cut.' },
      { format: 'Sheet — US Letter', dimensions: paperSize('LETTER', 'en'), usage: 'Glossy or matte sticker paper; cut along the magenta line.' },
      { format: 'Sheet — A4', dimensions: paperSize('A4', 'en'), usage: 'Glossy or matte sticker paper; cut along the magenta line.' },
    ],
    files: files.filter((f) => f.name !== 'size-guide.pdf').map((f) => ({ ...f, meta: f.name.endsWith('.png') ? { format: 'PNG', widthPx: STICKER.sizePx, heightPx: STICKER.sizePx, dpi: 300 } : { format: f.name.endsWith('.zip') ? 'ZIP (SVG/EPS/PDF)' : 'PDF' } })),
    extraTexts: brief.stickers.map((s) => s.nameEn),
  });

  const receive = (lang: 'ka' | 'en') =>
    lang === 'ka'
      ? [`${singles.length} სტიკერი ცალკე PNG-ად — ${stickerSize('ka')}, 300 DPI, გამჭვირვალე`, `დასაბეჭდი ფურცელი PDF — Letter ${paperSize('LETTER', 'ka')} და A4 ${paperSize('A4', 'ka')}, ჭრის ხაზით`, 'ვექტორული ფაილები: SVG, EPS, ვექტორული PDF (ZIP)', 'ზომების გზამკვლევი (PDF)', 'ციფრული ფაილი — ფიზიკური ნივთი არ იგზავნება']
      : [`${singles.length} stickers as separate PNGs — ${stickerSize('en')}, 300 DPI, transparent`, `Printable sheet PDF — Letter ${paperSize('LETTER', 'en')} and A4 ${paperSize('A4', 'en')}, with cut line`, 'Vector files: SVG, EPS, vector PDF (ZIP)', 'Size guide (PDF)', 'Digital download — no physical item is shipped'];
  return {
    category: ctx.category,
    titleKa: `CDC Studio — ${brief.nameKa} | ${singles.length} სტიკერი | PNG + PDF`,
    titleEn: `CDC Studio — ${brief.nameEn} | ${singles.length} Die-Cut Stickers | PNG + Printable Sheet`,
    descriptionKa: composeDescription('ka', { intro: brief.introKa, receive: receive('ka'), use: HOW_TO.ka, license: 'PERSONAL_USE' }),
    descriptionEn: composeDescription('en', { intro: brief.introEn, receive: receive('en'), use: HOW_TO.en, license: 'PERSONAL_USE' }),
    priceGel: ctx.priceGel,
    license: 'PERSONAL_USE',
    cover,
    gallery,
    files,
    etsy,
  };
};
