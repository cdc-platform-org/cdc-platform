/**
 * Product agent — print-on-demand design files sold as digital downloads:
 * T-shirt PNG (4500×5400, transparent), tote PNG (3600×3600, transparent)
 * and mug sublimation wraps (11 oz 2700×1050 + 15 oz 2850×1200), all 300 DPI.
 * Exports: generateTshirtPng, generateTotePng, generateMugWrap.
 *
 * One design per product. Transparent formats are drawn on a plain white
 * background and cut out in code (formats/transparent.ts). Store images:
 * typeset cover, two product mockups from the reusable photo library,
 * detail crop and the bilingual size guide. Sizes: formats/specs.ts.
 */
import sharp from 'sharp';
import { z } from 'zod';
import { generateArtwork, writeJson } from '../ai';
import { composeDescription } from '../listingText';
import { productMockup, ProductMockupKind } from '../mockups';
import { themeNotes } from '../themes';
import { DraftFile, ProductDraft } from '../publish';
import { POD_SPECS, PodFormat } from '../formats/specs';
import { placeOnCanvas, removePlainBackground, touchesEdge } from '../formats/transparent';
import { QaFailedError } from '../qa';
import { listingCover, sizeGuideInfographic, sizeGuidePdf, SizeRow, textureCloseUp } from '../formats/sizeGuide';
import { finishEtsyAssets } from '../formats/etsyAssets';
import { Generator, GeneratorContext, slug } from './shared';

const briefSchema = z.object({
  nameKa: z.string().min(3).max(80),
  nameEn: z.string().min(3).max(80),
  introKa: z.string().min(40).max(600),
  introEn: z.string().min(40).max(600),
  prompt: z.string().min(40).max(1200),
});

type Kind = 'TSHIRT' | 'TOTE' | 'MUG';

const PRODUCT_WORDS: Record<Kind, { en: string; ka: string; artRule: string }> = {
  TSHIRT: { en: 'T-shirt design', ka: 'მაისურის დიზაინი', artRule: 'one bold, centred standalone graphic for a t-shirt front (badge, illustration or emblem), clear silhouette, works on light and dark shirts' },
  TOTE: { en: 'Tote bag design', ka: 'ტოტ-ჩანთის დიზაინი', artRule: 'one centred standalone illustration for a canvas tote bag, clean shapes and a clear silhouette' },
  MUG: { en: 'Mug wrap', ka: 'ჭიქის დიზაინი', artRule: 'a seamless horizontal panorama that wraps around a mug, full-bleed background edge to edge, the main motif repeated or flowing so it looks good from both sides' },
};

const SYSTEM = (kind: Kind) => `You are the art director of CDC Studio, a Georgian shop selling digital design files for print-on-demand and home crafting.
Design ONE ${PRODUCT_WORDS[kind].en}: ${PRODUCT_WORDS[kind].artRule}.
Rules: original artwork only — never a named artist, brand, logo, franchise or copyrighted character; no text or lettering in the art.
"prompt" is a detailed English image-generation prompt (subject, style, palette, line weight).
Georgian text must be natural Georgian. introKa/introEn: 2 sentences on the design and who it suits (no prices).
Return JSON {"nameKa","nameEn","introKa","introEn","prompt"}.`;

const HOW_TO = {
  ka: ['გადახდის შემდეგ ჩამოტვირთეთ ფაილები.', 'ატვირთეთ PNG თქვენს საბეჭდ სერვისში ან სუბლიმაციის პრინტერზე ზომის შეცვლის გარეშე.', 'სუბლიმაციისთვის დაბეჭდეთ სარკისებურად (mirror), თუ თქვენი პროგრამა ამას ითხოვს.'],
  en: ['After payment, download the files.', 'Upload the PNG to your print service or sublimation printer at 100% size.', 'For sublimation, print mirrored if your software asks for it.'],
};

async function sizeRows(formats: PodFormat[]): Promise<SizeRow[]> {
  return formats.map((f) => ({
    label: POD_SPECS[f].noteEn.replace(/ \(.*\)$/, ''),
    pixels: `${POD_SPECS[f].widthPx} × ${POD_SPECS[f].heightPx} px`,
    sizesKa: `${POD_SPECS[f].inches.replace('in', 'დიუმი')} · ${POD_SPECS[f].transparent ? 'გამჭვირვალე ფონი' : 'სრული ფონი'}`,
    sizesEn: `${POD_SPECS[f].inches} · ${POD_SPECS[f].transparent ? 'transparent background' : 'full background'}`,
  }));
}

// Vision QA (strict) on the drawn picture, then a code check that the
// cut-out does not touch the image border; one regeneration if it does,
// QA_FAILED if it still does.
export async function cutOut(ctx: GeneratorContext, prompt: string, qa: 'pod' | 'sticker', size: '2048x2048' | '1024x1024', quality: 'high' | 'medium'): Promise<Buffer> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const art = await generateArtwork(ctx.cost, { prompt: attempt === 1 ? prompt : `${prompt}
Keep the whole design well inside the canvas.`, size, quality, qa, strictQa: true });
    const cut = await removePlainBackground(art);
    const edge = await touchesEdge(cut);
    ctx.cost.qa.push({ kind: qa, attempt, ok: !edge, problems: edge ? ['design touches the image edge after background removal'] : [], at: new Date().toISOString() });
    if (!edge) return cut;
  }
  throw new QaFailedError(qa, ['design is cut off at the image edge after background removal (twice)']);
}

async function build(ctx: GeneratorContext, kind: Kind): Promise<ProductDraft> {
  const brief = await writeJson(ctx.cost, SYSTEM(kind), `Theme: ${ctx.theme.theme}.\n${themeNotes(ctx.theme) || ''}`, briefSchema);
  const formats: PodFormat[] = kind === 'MUG' ? ['MUG_11OZ', 'MUG_15OZ'] : [kind];
  const files: DraftFile[] = [];
  let design: Buffer; // what the mockups and cover show

  if (kind === 'MUG') {
    const art = await generateArtwork(ctx.cost, { prompt: `${brief.prompt}\n\nSeamless wide horizontal mug-wrap artwork, full-bleed, no empty margins, no mug shown.`, size: '3072x1024', quality: ctx.quality, qa: 'background', strictQa: true });
    for (const f of formats) {
      const s = POD_SPECS[f];
      const png = await sharp(art).resize(s.widthPx, s.heightPx, { fit: 'cover', kernel: 'lanczos3' }).withMetadata({ density: 300 }).png({ compressionLevel: 9 }).toBuffer();
      files.push({ buffer: png, name: `${slug(brief.nameEn)}_${f === 'MUG_11OZ' ? '11oz' : '15oz'}_${s.widthPx}x${s.heightPx}px_300dpi.png`, mimetype: 'image/png' });
    }
    design = art;
  } else {
    const cut = await cutOut(ctx, `${brief.prompt}\n\nIsolated single design on a plain flat pure white background with wide empty margins on every side, no shadow, no t-shirt or bag shown, no frame.`, 'pod', '2048x2048', ctx.quality);
    const s = POD_SPECS[kind];
    const png = await placeOnCanvas(cut, s.widthPx, s.heightPx);
    files.push({ buffer: png, name: `${slug(brief.nameEn)}_${kind.toLowerCase()}_${s.widthPx}x${s.heightPx}px_300dpi_transparent.png`, mimetype: 'image/png' });
    design = cut;
  }

  const guide = await sizeGuidePdf(brief.nameEn, await sizeRows(formats), HOW_TO);
  files.push({ buffer: guide, name: 'size-guide.pdf', mimetype: 'application/pdf' });

  const mock: ProductMockupKind = kind;
  const flat = await sharp(design).flatten({ background: '#ffffff' }).png().toBuffer();
  const cover = await listingCover([flat], `${brief.nameKa}`, `${PRODUCT_WORDS[kind].en} · ${formats.map((f) => POD_SPECS[f].inches).join(' + ')} · 300 DPI`);
  const gallery = [
    await productMockup(ctx.cost, design, mock),
    await productMockup(ctx.cost, design, mock),
    await textureCloseUp(flat),
    await sizeGuideInfographic(guide),
  ];

  const etsy = await finishEtsyAssets({
    title: brief.nameEn,
    mockups: [gallery[0], gallery[1], gallery[2]],
    badge: '300 DPI PNG • Printable • Instant Download',
    sizes: formats.map((f) => `${POD_SPECS[f].noteEn}: ${POD_SPECS[f].widthPx} × ${POD_SPECS[f].heightPx} px (${POD_SPECS[f].inches})${POD_SPECS[f].transparent ? ', transparent' : ''}`),
    sizeRows: formats.map((f) => ({
      format: POD_SPECS[f].noteEn,
      dimensions: `${POD_SPECS[f].widthPx} × ${POD_SPECS[f].heightPx} px · ${POD_SPECS[f].inches} · 300 DPI`,
      usage: kind === 'MUG' ? 'Sublimation paper + sublimation ink on a white coated mug; print mirrored if your software asks.' : 'DTG, DTF or screen printing; upload the PNG at 100% size.',
    })),
    files: files.filter((f) => f.name.endsWith('.png')).map((f, i) => ({ ...f, meta: { format: 'PNG', widthPx: POD_SPECS[formats[i] ?? formats[0]].widthPx, heightPx: POD_SPECS[formats[i] ?? formats[0]].heightPx, dpi: 300 } })),
  });

  const receive = (lang: 'ka' | 'en') => [
    ...formats.map((f) => `${lang === 'ka' ? POD_SPECS[f].noteKa : POD_SPECS[f].noteEn} — PNG ${POD_SPECS[f].widthPx} × ${POD_SPECS[f].heightPx} px, 300 DPI${POD_SPECS[f].transparent ? (lang === 'ka' ? ', გამჭვირვალე ფონი' : ', transparent background') : ''}`),
    lang === 'ka' ? 'ზომების გზამკვლევი (PDF)' : 'Size guide (PDF)',
    lang === 'ka' ? 'ციფრული ფაილი — ფიზიკური ნივთი არ იგზავნება' : 'Digital download — no physical item is shipped',
  ];
  return {
    category: ctx.category,
    titleKa: `CDC Studio — ${brief.nameKa} | ${PRODUCT_WORDS[kind].ka} | PNG 300 DPI`,
    titleEn: `CDC Studio — ${brief.nameEn} | ${PRODUCT_WORDS[kind].en} | PNG 300 DPI`,
    descriptionKa: composeDescription('ka', { intro: brief.introKa, receive: receive('ka'), use: HOW_TO.ka, license: 'PERSONAL_USE' }),
    descriptionEn: composeDescription('en', { intro: brief.introEn, receive: receive('en'), use: HOW_TO.en, license: 'PERSONAL_USE' }),
    priceGel: ctx.priceGel,
    license: 'PERSONAL_USE',
    cover,
    gallery,
    files,
    etsy,
  };
}

export const generateTshirtPng: Generator = (ctx) => build(ctx, 'TSHIRT');
export const generateTotePng: Generator = (ctx) => build(ctx, 'TOTE');
export const generateMugWrap: Generator = (ctx) => build(ctx, 'MUG');
