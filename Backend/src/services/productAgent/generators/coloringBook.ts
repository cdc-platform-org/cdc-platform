/**
 * Product agent — coloring books (default 30 pages, 10–50 via the studio
 * pipeline's pageCount): bold line-art pages, colour cover with a typeset
 * title, print PDFs for Letter and A4.
 * Exports: generateColoringBook.
 *
 * Before any image is made, the run's estimate (formats/coloring.ts) is
 * checked against what is left of the product agent's monthly budget, so a
 * 50-page book never pushes spend over it. Pages go through vision QA
 * ('lineart') and a hard threshold cleanup.
 */
import { z } from 'zod';
import { generateArtwork, writeJson } from '../ai';
import { composeDescription } from '../listingText';
import { renderPdfPages } from '../files';
import { flatLayMockup } from '../mockups';
import { themeNotes } from '../themes';
import { getProductAgentSettings, getSpendSummary } from '../settings';
import { renderTemplatePdf } from '../template/renderPdf';
import { buildColoringPdf, clampPageCount, cleanLineArt, coloringBookEstimate } from '../formats/coloring';
import { listingCover, sizeGuideInfographic, sizeGuidePdf } from '../formats/sizeGuide';
import { PAPER, paperSize } from '../formats/specs';
import { finishEtsyAssets } from '../formats/etsyAssets';
import { buildVectorZip } from '../formats/vectorPack';
import { Generator, Layout, newTemplate, slug } from './shared';

// Line art is cleaned at 7.5 × 10 in, which fits inside both Letter and A4
// with a 0.5 in margin.
const PAGE_W = 2250;
const PAGE_H = 3000;

const briefSchema = (pages: number) =>
  z.object({
    titleKa: z.string().min(3).max(80),
    titleEn: z.string().min(3).max(80),
    introKa: z.string().min(40).max(700),
    introEn: z.string().min(40).max(700),
    audience: z.enum(['kids', 'adults']),
    style: z.string().min(10).max(400),
    coverPrompt: z.string().min(30).max(800),
    pages: z.array(z.object({ subject: z.string().min(5).max(200) })).length(pages),
  });

const SYSTEM = (pages: number) => `You are the editor of CDC Studio's coloring books. Plan ONE coloring book of exactly ${pages} pages on the theme.
Every page: one clear scene or subject that suits bold black line art with large areas to colour; vary the subjects, keep one consistent style. Never a named artist, brand, franchise or copyrighted character; no text in the art.
"style" describes the line style for every page (e.g. "bold and easy, thick uniform outlines, cute rounded shapes"). "coverPrompt": a full-colour cover illustration of the same theme (no text).
Georgian must be natural. introKa/introEn: 2–3 sentences for the listing (who it is for, what is inside; no prices).
Return JSON {"titleKa","titleEn","introKa","introEn","audience":"kids|adults","style","coverPrompt","pages":[{"subject"} x ${pages}]}.`;

const HOW_TO = {
  ka: ['გადახდის შემდეგ ჩამოტვირთეთ PDF — Letter (აშშ) ან A4.', 'დაბეჭდეთ 100%-ით, სასურველია სქელ (120 გ/მ²+) ქაღალდზე.', 'შეგიძლიათ დაბეჭდოთ რამდენჯერაც გინდათ პირადი სარგებლობისთვის.'],
  en: ['After payment, download the PDF — Letter (US) or A4.', 'Print at 100%, ideally on heavier (120 gsm+) paper.', 'Print as many copies as you like for personal use.'],
};

async function coverWithTitle(art: Buffer, title: string, subtitle: string): Promise<Buffer> {
  const t = newTemplate(title, 'ka', 216, 279);
  const L = new Layout('bookcover');
  L.rect(0, 0, 216, 46, { fill: '#ffffff', opacity: 0.92 });
  L.text(12, 10, 192, 18, title, { fontSizePt: 26, fontWeight: 700, align: 'center', color: '#1f2328' });
  L.text(12, 30, 192, 9, subtitle, { fontSizePt: 12, align: 'center', color: '#5b4bdb' });
  t.pages.push({ id: 'cover', background: { imageUrl: 'asset:cover' }, elements: L.elements });
  const pdf = await renderTemplatePdf(t, async () => art);
  const [png] = await renderPdfPages(pdf, 1, PAPER.LETTER.widthPx);
  return png;
}

export const generateColoringBook: Generator = async (ctx) => {
  const pages = clampPageCount(ctx.options?.pageCount);
  const estimate = coloringBookEstimate(pages);
  const [settings, spend] = await Promise.all([getProductAgentSettings(), getSpendSummary()]);
  if (spend.monthUsd + estimate.usd > settings.monthlyBudgetUsd) {
    throw new Error(`A ${pages}-page coloring book (~$${estimate.usd}) would exceed this month's product agent budget ($${spend.monthUsd} of $${settings.monthlyBudgetUsd} used).`);
  }
  const brief = await writeJson(ctx.cost, SYSTEM(pages), `Theme: ${ctx.theme.theme}.\n${themeNotes(ctx.theme) || ''}`, briefSchema(pages));

  const lineArt: Buffer[] = [];
  for (const p of brief.pages) {
    const art = await generateArtwork(ctx.cost, {
      prompt: `Coloring book page for ${brief.audience}: ${p.subject}. ${brief.style}. Clean bold black outlines on pure white, no shading, no grey fills, no text, no border, large simple areas to colour, portrait page.`,
      size: '1024x1536',
      quality: 'medium',
      qa: 'coloring',
      strictQa: true,
    });
    lineArt.push(await cleanLineArt(art, PAGE_W, PAGE_H));
  }
  const coverArt = await generateArtwork(ctx.cost, { prompt: `${brief.coverPrompt}\n\nFull-colour coloring book cover illustration, portrait, keep the top quarter calm for a title.`, size: '2048x3072', quality: ctx.quality });
  const subtitleKa = `${pages} გვერდი გასაფერადებლად`;
  const cover = await coverWithTitle(coverArt, brief.titleKa, subtitleKa);

  const base = slug(brief.titleEn);
  const letter = await buildColoringPdf(lineArt, 'LETTER', brief.titleEn, cover);
  const a4 = await buildColoringPdf(lineArt, 'A4', brief.titleEn, cover);
  const guide = await sizeGuidePdf(brief.titleEn, (['LETTER', 'A4'] as const).map(key => ({
    label: PAPER[key].id,
    pixels: '—',
    sizesKa: `${paperSize(key, 'ka')} · ${pages} გვერდი + ყდა`,
    sizesEn: `${paperSize(key, 'en')} · ${pages} pages + cover`,
  })), HOW_TO);

  // Every page traced to SVG / EPS / vector PDF (+ the 300 DPI PNGs).
  const vectors = await buildVectorZip(lineArt.map((png, i) => ({ name: `page-${String(i + 1).padStart(2, '0')}`, png })), 'lineart', { includePng: true });
  const samples = await Promise.all(lineArt.slice(0, 3));
  const pageRenders = [cover, ...samples];
  const coverImage = await listingCover([cover, samples[0], samples[1]], brief.titleKa, `${pages} pages · Letter + A4 PDF`, '#f3efe6');
  const gallery = [
    await flatLayMockup(ctx.cost, pageRenders.slice(0, 3)),
    await flatLayMockup(ctx.cost, [samples[0]]),
    await flatLayMockup(ctx.cost, [samples[2] ?? samples[0]]),
    await listingCover(lineArt.slice(3, 6).length ? lineArt.slice(3, 6) : samples, brief.titleEn, 'Bold clean line art', '#eef1f6'),
    await sizeGuideInfographic(guide),
  ];
  const receive = (lang: 'ka' | 'en') =>
    lang === 'ka'
      ? [`${pages} გასაფერადებელი გვერდი + ფერადი ყდა`, `PDF ორ ზომაში: Letter ${paperSize('LETTER', 'ka')} და A4 ${paperSize('A4', 'ka')} (300 DPI)`, 'ვექტორული ფაილები: SVG, EPS და ვექტორული PDF თითო გვერდზე + PNG (ZIP)', 'ზომების გზამკვლევი (PDF)', 'ციფრული ფაილი — ფიზიკური წიგნი არ იგზავნება']
      : [`${pages} coloring pages + colour cover`, `PDF in two sizes: Letter ${paperSize('LETTER', 'en')} and A4 ${paperSize('A4', 'en')} (300 DPI)`, 'Vector files: SVG, EPS and vector PDF for every page + PNG (ZIP)', 'Size guide (PDF)', 'Digital download — no physical book is shipped'];
  // English edition for Etsy: English cover title inside the PDFs, text-free cover image.
  const coverEn = await coverWithTitle(coverArt, brief.titleEn, `${pages} coloring pages`);
  const letterEn = await buildColoringPdf(lineArt, 'LETTER', brief.titleEn, coverEn);
  const a4En = await buildColoringPdf(lineArt, 'A4', brief.titleEn, coverEn);
  const etsy = await finishEtsyAssets({
    title: brief.titleEn,
    mockups: [gallery[1], await flatLayMockup(ctx.cost, [coverEn, samples[0], samples[1] ?? samples[0]]), gallery[2]],
    badge: 'Printable PDF • US Letter + A4 • Instant Download',
    sizes: [`${pages} coloring pages + cover`, `US Letter ${paperSize('LETTER', 'en')}`, `A4 ${paperSize('A4', 'en')}`, '300 DPI, bold clean line art', 'SVG, EPS, vector PDF + PNG'],
    sizeRows: [
      { format: 'US Letter PDF', dimensions: `${paperSize('LETTER', 'en')} · ${pages} pages + cover · 300 DPI`, usage: 'Smooth printer paper 100–160 gsm; markers: one side only.' },
      { format: 'A4 PDF', dimensions: `${paperSize('A4', 'en')} · ${pages} pages + cover · 300 DPI`, usage: 'Smooth printer paper 100–160 gsm; markers: one side only.' },
      { format: 'Vector + PNG pack', dimensions: 'SVG, EPS, vector PDF, PNG per page', usage: 'Any size printing, Cricut, digital coloring apps.' },
    ],
    files: [
      { buffer: letterEn, name: `${base}_coloring-book_Letter.pdf`, mimetype: 'application/pdf', meta: { format: 'PDF', dpi: 300 } },
      { buffer: a4En, name: `${base}_coloring-book_A4.pdf`, mimetype: 'application/pdf', meta: { format: 'PDF', dpi: 300 } },
      { buffer: vectors, name: `${base}_vector-svg-eps-pdf_png.zip`, mimetype: 'application/zip', meta: { format: 'ZIP (SVG/EPS/PDF/PNG)' } },
    ],
  });
  console.log(`[product-agent] coloring book ${pages} pages, estimate $${estimate.usd}, ${estimate.images} images (~${estimate.minutes} min)`);
  return {
    category: ctx.category,
    titleKa: `CDC Studio — ${brief.titleKa} | გასაფერადებელი ალბომი | ${pages} გვერდი`,
    titleEn: `CDC Studio — ${brief.titleEn} | Printable Coloring Book | ${pages} Pages`,
    descriptionKa: composeDescription('ka', { intro: brief.introKa, receive: receive('ka'), use: HOW_TO.ka, license: 'PERSONAL_USE' }),
    descriptionEn: composeDescription('en', { intro: brief.introEn, receive: receive('en'), use: HOW_TO.en, license: 'PERSONAL_USE' }),
    priceGel: ctx.priceGel,
    license: 'PERSONAL_USE',
    cover: coverImage,
    gallery,
    etsy,
    files: [
      { buffer: letter, name: `${base}_coloring-book_Letter.pdf`, mimetype: 'application/pdf' },
      { buffer: a4, name: `${base}_coloring-book_A4.pdf`, mimetype: 'application/pdf' },
      { buffer: guide, name: 'size-guide.pdf', mimetype: 'application/pdf' },
      { buffer: vectors, name: `${base}_vector-svg-eps-pdf_png.zip`, mimetype: 'application/zip' },
    ],
  };
};
