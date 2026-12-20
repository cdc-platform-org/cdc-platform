/**
 * Sewing pattern studio — instruction PDF (A4) in ONE language: cover with flat sketches, parts list with cut counts,
 * fabric and notions, size chart, print and assembly notes, then the 0-to-finish guide (guidePdf.ts).
 * Exports: renderSpecPdf, fabricAdvice, partRows, fabricMetres.
 *
 * Two files per kit: `instructions-EN.pdf` (no Georgian at all, for Etsy buyers) and `instructions-KA.pdf` (Georgian,
 * for CDC store buyers). Admin-typed text in the other script (e.g. a Georgian title) is replaced by a neutral default.
 * Every page ends with the brand / creator / studio credit line (attribution.ts).
 */
import { PDFDocument } from 'pdf-lib';
import { hasGeorgian } from '../../utils/georgianText';
import { applyPdfAttribution, attributionBlock, attributionLine, resolveAttribution } from './attribution';
import { bbox, polygonArea } from './geometry';
import { cutLabel, transformPrims, type Prim } from './drawing';
import { flatSketch, primsBox } from './flatSketch';
import { MM_PT, PdfFonts, drawPrims } from './pdf';
import { chartPrims, sizeLabel } from './sizeChart';
import { renderGuidePages } from './guidePdf';
import type { PatternContent } from './content';
import { GARMENT_LABELS } from './spec';
import type { GarmentType, GradedPattern } from './types';

const INK = '#111827';
const MUTED = '#6b7280';
const ACCENT = '#5b4bdb';

export const fabricAdvice: Record<GarmentType, { en: string[]; ka: string[] }> = {
  tshirt: { en: ['Cotton jersey or interlock, 180–220 gsm, 4-way stretch ideal', 'Rib knit for the neck band', 'Ballpoint/jersey needle, stretch or zig-zag stitch'], ka: ['ბამბის ტრიკოტაჟი, 180–220 გ/კვ.მ, სასურველია ორმხრივი გაჭიმვით', 'რიბანა ყელის ზოლისთვის', 'ბურთულიანი/ტრიკოტაჟის ნემსი, გაჭიმვადი ან ზიგზაგის ნაკერი'] },
  dress: { en: ['Cotton poplin, lawn or linen blend, 100–150 gsm', 'Matching thread, bias tape or self-fabric bias binding', 'Optional: hidden zip 35–50 cm'], ka: ['ბამბის პოპლინი, ბატისტი ან სელის ნარევი, 100–150 გ/კვ.მ', 'შესაბამისი ძაფი, ირიბი ბეიკა ან იმავე ქსოვილის ირიბი ზოლი', 'სურვილისამებრ: ფარული ელვა 35–50 სმ'] },
  skirt: { en: ['Cotton, viscose or light denim, 120–200 gsm', 'Elastic 25 mm for the waist', 'Matching thread'], ka: ['ბამბა, ვისკოზა ან მსუბუქი ჯინსი, 120–200 გ/კვ.მ', 'რეზინი 25 მმ წელზე', 'შესაბამისი ძაფი'] },
  hoodie: { en: ['French terry or sweatshirt fleece, 240–320 gsm', 'Rib knit with 5% elastane for cuffs and hem band', 'Open-end zip of the garment length, jersey needle'], ka: ['ფრანგული ტერი ან ფლისი, 240–320 გ/კვ.მ', 'რიბანა 5% ელასტანით მანჟეტებისა და ბოლოს ზოლისთვის', 'ბოლომდე გასახსნელი ელვაშესაკრავი ნაკეთობის სიგრძის, ტრიკოტაჟის ნემსი'] },
  vest: { en: ['Suiting, twill or quilted fabric, 180–260 gsm, plus a matching lining', 'Light fusible interfacing for the front facings', 'Buttons or a zip, matching thread'], ka: ['კოსტუმის ქსოვილი, ტვილი ან სტეგანი, 180–260 გ/კვ.მ და შესაბამისი სარჩული', 'მსუბუქი ფლიზელინი წინა ზოლებისთვის', 'ღილები ან ელვა, შესაბამისი ძაფი'] },
  trousers: { en: ['Cotton twill, chino or stretch denim, 200–300 gsm', 'Waistband interfacing and 30–40 mm elastic (optional)', 'Matching thread, denim needle for heavy cloth'], ka: ['ბამბის ტვილი, ჩინო ან გაჭიმვადი ჯინსი, 200–300 გ/კვ.მ', 'ფლიზელინი წელის ქამრისთვის და 30–40 მმ რეზინი (სურვილისამებრ)', 'შესაბამისი ძაფი, მკვრივი ქსოვილისთვის ჯინსის ნემსი'] },
  shorts: { en: ['Cotton twill, linen or light denim, 150–250 gsm', '30–40 mm elastic for the waist', 'Matching thread'], ka: ['ბამბის ტვილი, სელი ან მსუბუქი ჯინსი, 150–250 გ/კვ.მ', '30–40 მმ რეზინი წელზე', 'შესაბამისი ძაფი'] },
  apron: { en: ['Cotton canvas, drill or linen, 180–260 gsm', 'Pre-wash the fabric before cutting', 'Matching thread, strong needle (90/14)'], ka: ['ბამბის ტილო, დრილი ან სელი, 180–260 გ/კვ.მ', 'გამოჭრამდე ქსოვილი წინასწარ გარეცხეთ', 'შესაბამისი ძაფი, მტკიცე ნემსი (90/14)'] },
  jacket: { en: ['Softshell, twill or fleece, 200–320 gsm', 'Rib knit for cuffs and hem band, open-end zip of the garment length', 'Interfacing for the collar, matching thread'], ka: ['სოფტშელი, ტვილი ან ფლისი, 200–320 გ/კვ.მ', 'რიბანა მანჟეტებისა და ბოლოს ზოლისთვის, ბოლომდე გასახსნელი ელვაშესაკრავი ნაკეთობის სიგრძის', 'ფლიზელინი საყელოსთვის, შესაბამისი ძაფი'] },
  shirt: { en: ['Cotton poplin, oxford or linen, 100–150 gsm', 'Fusible interfacing for collar, stand and cuffs', 'Buttons (8–10), matching thread'], ka: ['ბამბის პოპლინი, ოქსფორდი ან სელი, 100–150 გ/კვ.მ', 'ფლიზელინი საყელოს, დგარისა და მანჟეტებისთვის', 'ღილები (8–10), შესაბამისი ძაფი'] },
  hat: { en: ['Cotton twill or denim, 150–220 gsm (reversible with a lining)', 'Optional light interfacing for the brim', 'Matching thread'], ka: ['ბამბის ტვილი ან ჯინსი, 150–220 გ/კვ.მ (ორმხრივი, სარჩულით)', 'სურვილისამებრ მსუბუქი ფლიზელინი ფარფლისთვის', 'შესაბამისი ძაფი'] },
  scarf: { en: ['Fleece, wool blend or cotton flannel, 180–300 gsm', 'No fastenings needed', 'Matching thread, ballpoint needle for knits'], ka: ['ფლისი, შალის ნარევი ან ბამბის ფლანელი, 180–300 გ/კვ.მ', 'დამატებითი ფურნიტურა არ სჭირდება', 'შესაბამისი ძაფი, ტრიკოტაჟისთვის ბურთულიანი ნემსი'] },
  sweatshirt: { en: ['French terry or sweatshirt fleece, 240–320 gsm', 'Rib knit with 5% elastane for the neckband, cuffs and hem band', 'Ballpoint needle 90/14, stretch or overlock stitch'], ka: ['ფრანგული ტერი ან ფლისი, 240–320 გ/კვ.მ', 'რიბანა 5% ელასტანით ყელის ზოლის, მანჟეტებისა და ბოლოს ზოლისთვის', 'ბურთულიანი ნემსი 90/14, გაჭიმვადი ან ოვერლოკის ნაკერი'] },
  joggers: { en: ['French terry or sweatshirt fleece, 240–320 gsm', 'Rib knit with 5% elastane for the ankle cuffs; 30–40 mm elastic and a drawstring for the waist', 'Optional contrast fabric for the side colour-block panels'], ka: ['ფრანგული ტერი ან ფლისი, 240–320 გ/კვ.მ', 'რიბანა 5% ელასტანით კოჭის მანჟეტებისთვის; 30–40 მმ რეზინი და ბაწარი წელზე', 'სურვილისამებრ საპირისპირო ფერის ქსოვილი გვერდითი ზოლებისთვის'] },
  tracksuit: { en: ['French terry or sweatshirt fleece, 240–320 gsm (one fabric for the whole set)', 'Rib knit with 5% elastane for the neckband, cuffs, hem band and ankle cuffs', '30–40 mm elastic and a drawstring for the joggers waist; optional contrast fabric for side panels'], ka: ['ფრანგული ტერი ან ფლისი, 240–320 გ/კვ.მ (მთელი ორეულისთვის ერთი ქსოვილი)', 'რიბანა 5% ელასტანით ყელის ზოლის, მანჟეტების, ბოლოს ზოლისა და კოჭის მანჟეტებისთვის', '30–40 მმ რეზინი და ბაწარი ჯოგერის წელზე; სურვილისამებრ საპირისპირო ფერის ქსოვილი გვერდითი ზოლებისთვის'] },
  tote: { en: ['Canvas or heavy cotton, 250–350 gsm', 'Optional interfacing for the straps', 'Heavy-duty needle (90/14) and strong thread'], ka: ['ტილო ან მკვრივი ბამბა, 250–350 გ/კვ.მ', 'სურვილისამებრ ფლიზელინი სახელურებისთვის', 'მკვრივი ქსოვილის ნემსი (90/14) და მტკიცე ძაფი'] },
};

/** Parts list rows for the middle size in one language: name, size on the cloth (cm), cut instruction. */
export function partRows(pattern: GradedPattern, lang: 'en' | 'ka' = 'en'): string[][] {
  const mid = pattern.spec.sizes[Math.floor((pattern.spec.sizes.length - 1) / 2)];
  return pattern.pieces.map((p) => {
    const b = bbox(p.stitch[mid]);
    const c = cutLabel(p.cut);
    return [lang === 'en' ? p.nameEn : p.nameKa || p.nameEn, `${(b.w / 10).toFixed(1)} × ${(b.h / 10).toFixed(1)}`, c[lang]];
  });
}

/** Rough fabric need in metres (140 cm wide cloth, 35% layout waste) for one size. */
export function fabricMetres(pattern: GradedPattern, size: string): number {
  let area = 0;
  for (const p of pattern.pieces) {
    const poly = p.cutLine[size];
    if (!poly) continue;
    const a = Math.abs(polygonArea(poly)) * (p.cut.onFold ? 2 : 1) * p.cut.count;
    area += a;
  }
  return Math.round(((area * 1.35) / 1400 / 1000 + 0.1) * 10) / 10;
}

function table(x: number, y: number, widths: number[], rows: string[][], header: string[], size = 3.6): Prim[] {
  const prims: Prim[] = [];
  const rowH = 7.2;
  const all = [header, ...rows];
  all.forEach((row, ri) => {
    const yy = y + ri * rowH;
    if (ri === 0) prims.push({ t: 'rect', x, y: yy - 5, w: widths.reduce((a, b) => a + b, 0), h: rowH, style: { stroke: '#eef2ff', width: 0.1, fill: '#eef2ff' } });
    let xx = x;
    row.forEach((cell, ci) => {
      prims.push({ t: 'text', x: xx + 1.5, y: yy, size, text: cell, anchor: 'start', color: ri === 0 ? ACCENT : INK, bold: ri === 0 });
      xx += widths[ci];
    });
    prims.push({ t: 'poly', pts: [{ x, y: yy + 2.2 }, { x: x + widths.reduce((a, b) => a + b, 0), y: yy + 2.2 }], closed: false, style: { stroke: '#e5e7eb', width: 0.15 } });
  });
  return prims;
}

const bullets = (x: number, y: number, items: string[], size = 3.8, gap = 5.6): Prim[] =>
  items.map((t, i) => ({ t: 'text' as const, x, y: y + i * gap, size, text: `• ${t}`, anchor: 'start' as const, color: INK }));

const COPY = {
  en: {
    docTitle: 'cover sheet & instructions',
    subtitle: (brand: string, a: string, b: string) => `${brand} · PDF sewing pattern · ${a}–${b}`,
    formats: (label: string) => `${label} — A4 home print + A0 copyshop`,
    view: { front: 'FRONT', back: 'BACK' },
    included: 'WHAT IS INCLUDED',
    items: (a: string, b: string, n: number, sa: number, hem: number) => [
      `Graded pattern ${a}–${b} (${n} sizes)`,
      'A4 home-print PDF, numbered pages + assembly map',
      'A0 / wide-roll copyshop PDF at 1:1',
      'SVG vector file',
      `Seam allowance ${sa} mm and hem ${hem} mm included`,
    ],
    notes: 'Style notes',
    parts: 'PARTS LIST',
    partsHead: (mid: string) => ['Piece', `cm (${mid})`, 'Cut'],
    fabric: 'FABRIC & NOTIONS',
    approx: (w: number, a: string, am: number, b: string, bm: number) => `Approx. fabric (${w} cm wide): ${a} ${am} m · ${b} ${bm} m — full table on the guide pages`,
    printing: 'PRINTING & ASSEMBLY',
    printSteps: ['A4: print at 100% / Actual size — check the 100 mm square on page 1.', 'Trim each page on the border, match the numbered diamonds, tape.', 'Copyshop: send the A0 file; ask for 100% scale, no fit-to-page.'],
    rights: (brand: string) => `© ${brand}. Personal use only.`,
  },
  ka: {
    docTitle: 'ინსტრუქცია',
    subtitle: (brand: string, a: string, b: string) => `${brand} · PDF საკერავი თარგი · ზომები ${a}–${b}`,
    formats: (label: string) => `${label} — A4 სახლში დასაბეჭდი + A0 კოპირების ცენტრისთვის`,
    view: { front: 'წინა ხედი', back: 'უკანა ხედი' },
    included: 'რა შედის',
    items: (a: string, b: string, n: number, sa: number, hem: number) => [
      `დაგრადირებული თარგი, ზომები ${a}–${b} (${n} ზომა)`,
      'A4 PDF სახლში დასაბეჭდად: გადანომრილი გვერდები და ასაწყობი რუკა',
      'A0 / განიერი რულონის PDF კოპირების ცენტრისთვის, მასშტაბი 1:1',
      'ვექტორული SVG ფაილი',
      `ნაკერის მარაგი ${sa} მმ და ბოლოს მარაგი ${hem} მმ უკვე შედის თარგში`,
    ],
    notes: 'სტილის შენიშვნები',
    parts: 'ნაწილების სია',
    partsHead: (mid: string) => ['ნაწილი', `სმ (${mid})`, 'გამოჭრა'],
    fabric: 'ქსოვილი და ფურნიტურა',
    approx: (w: number, a: string, am: number, b: string, bm: number) => `ქსოვილის სავარაუდო ხარჯი (სიგანე ${w} სმ): ${a} — ${am} მ · ${b} — ${bm} მ; სრული ცხრილი გზამკვლევის გვერდებზეა`,
    printing: 'დაბეჭდვა და აწყობა',
    printSteps: ['A4: დაბეჭდეთ 100%-ზე (რეალური ზომით) და პირველ გვერდზე შეამოწმეთ 100 მმ კვადრატი.', 'გვერდები ჩარჩოს გასწვრივ მოაჭერით, გადანომრილი რომბები დაამთხვიეთ და მიაწებეთ.', 'კოპირების ცენტრი: გაუგზავნეთ A0 ფაილი და მოითხოვეთ 100% მასშტაბი, გვერდზე მორგების გარეშე.'],
    rights: (brand: string) => `© ${brand}. მხოლოდ პირადი გამოყენებისთვის.`,
  },
};

const fitText = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/** The cover sheet + guide as ONE language: 'en' has no Georgian text, 'ka' no English copy (names stay as typed). */
export async function renderSpecPdf(pattern: GradedPattern, content: PatternContent, lang: 'en' | 'ka' = 'en'): Promise<Buffer> {
  const { spec } = pattern;
  const L = COPY[lang];
  const label = GARMENT_LABELS[spec.garment];
  const credit = resolveAttribution(spec.attribution);
  // Admin-typed title / notes go only into the document of their own script.
  const ownScript = (s: string) => (lang === 'ka' ? hasGeorgian(s) : !hasGeorgian(s));
  const title = spec.title && ownScript(spec.title) && spec.title.length <= 52 ? spec.title : lang === 'ka' ? `${label.ka} — საკერავი თარგი` : `${label.en} sewing pattern`;
  const brand = lang === 'en' && hasGeorgian(spec.brand) ? credit.organization : spec.brand;
  const doc = await PDFDocument.create();
  doc.setTitle(`${title} — ${L.docTitle}`);
  applyPdfAttribution(doc, credit, L.docTitle);
  const fonts = new PdfFonts(doc);
  const H = 297 * MM_PT;
  const size = (s: string) => sizeLabel(s, lang);
  const first = size(spec.sizes[0]);
  const last = size(spec.sizes[spec.sizes.length - 1]);
  const mid = size(spec.sizes[Math.floor((spec.sizes.length - 1) / 2)]);
  const T = (x: number, y: number, sz: number, text: string, extra: Partial<Extract<Prim, { t: 'text' }>> = {}): Prim => ({ t: 'text', x, y, size: sz, text, anchor: 'start', color: INK, ...extra });
  const footer = (): Prim => T(14, 289, 2.6, attributionLine(credit, lang), { color: MUTED });

  // Page 1 — cover
  const p1 = doc.addPage([210 * MM_PT, H]);
  const prims1: Prim[] = [
    { t: 'rect', x: 0, y: 0, w: 210, h: 46, style: { stroke: ACCENT, width: 0, fill: ACCENT } },
    T(14, 20, 11, title, { color: '#ffffff', bold: true }),
    T(14, 29, 5, L.subtitle(brand, first, last), { color: '#e0e7ff' }),
    T(14, 38, 4, L.formats(lang === 'ka' ? label.ka : label.en), { color: '#e0e7ff' }),
  ];
  for (const [i, view] of (['front', 'back'] as const).entries()) {
    const sk = flatSketch(spec, view);
    const bb = primsBox(sk);
    const k = Math.min(78 / Math.max(bb.w, 1), 120 / Math.max(bb.h, 1));
    const cx = 58 + i * 94;
    prims1.push(...transformPrims(sk, k, cx - ((bb.minX + bb.maxX) / 2) * k, 66 - bb.minY * k));
    prims1.push(T(cx, 62, 4.4, L.view[view], { anchor: 'middle', bold: true, color: MUTED }));
  }
  prims1.push(T(14, 200, 5, L.included, { bold: true }));
  prims1.push(...bullets(14, 208, L.items(first, last, spec.sizes.length, spec.seamAllowanceMm, spec.hemAllowanceMm)));
  if (spec.styleNotes && ownScript(spec.styleNotes)) prims1.push(T(14, 244, 3.8, fitText(`${L.notes} · ${spec.styleNotes}`, 110), { color: MUTED }));
  // Attribution block at the bottom of the cover, under everything else on the page.
  prims1.push(...attributionBlock(credit, 14, 262, lang));
  prims1.push(footer());
  await drawPrims(p1, fonts, prims1, { ox: 0, oy: 0, pageHpt: H });

  // Page 2 — parts list, fabric & notions
  const p2 = doc.addPage([210 * MM_PT, H]);
  const prims2: Prim[] = [T(14, 22, 8, L.parts, { bold: true })];
  prims2.push(...table(14, 36, [86, 28, 68], partRows(pattern, lang), L.partsHead(mid)));
  const fy = 36 + (pattern.pieces.length + 2) * 7.2 + 8;
  prims2.push(T(14, fy, 5.5, L.fabric, { bold: true }));
  const fabricLines = content.guide.fabric.recommended.slice(0, 3).map((x) => fitText(lang === 'en' ? x.en : x.ka || x.en, 70));
  prims2.push(...bullets(14, fy + 8, fabricLines));
  const fy2 = fy + 8 + fabricLines.length * 5.6 + 6;
  const yd = content.guide.fabric.yardage;
  prims2.push(T(14, fy2, 4.2, L.approx(content.guide.fabric.widthCm, first, yd[0]?.metres ?? 0, last, yd[yd.length - 1]?.metres ?? 0), { color: MUTED }));
  prims2.push(footer());
  await drawPrims(p2, fonts, prims2, { ox: 0, oy: 0, pageHpt: H });

  // Page 3 — size chart + print guide
  const p3 = doc.addPage([210 * MM_PT, H]);
  const chart = chartPrims(content.sizeChart, 14, 22, 182, { font: 3.4, lang });
  const prims3: Prim[] = [...chart.prims];
  const gy = 22 + chart.height + 10;
  prims3.push(T(14, gy, 5.5, L.printing, { bold: true }));
  prims3.push(...bullets(14, gy + 8, L.printSteps));
  prims3.push(T(14, 282, 3.4, L.rights(brand), { color: MUTED }));
  prims3.push(footer());
  await drawPrims(p3, fonts, prims3, { ox: 0, oy: 0, pageHpt: H });
  await renderGuidePages(doc, fonts, content.guide, title, brand, spec, lang, attributionLine(credit, lang));
  return Buffer.from(await doc.save());
}
