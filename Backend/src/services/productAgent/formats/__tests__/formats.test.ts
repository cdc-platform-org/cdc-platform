// Format helpers: pixel sizes at 300 DPI, transparent cut-out on a fixture,
// sticker sheet layout + die-cut, coloring-book estimate/cleanup, and the
// vector outputs (SVG / EPS / vector PDF). No network, no AI.
import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import { DPI, ISO_A_SIZES, PAPER, POD_SPECS, paperSize, podSize, px, STICKER } from '../specs';
import { printMeasurement } from '../measurements';
import { alphaStats, placeOnCanvas, removePlainBackground } from '../transparent';
import { buildStickerSheetPdf, dieCut, stickerSheetLayout } from '../stickerSheet';
import { cleanLineArt, clampPageCount, coloringBookEstimate } from '../coloring';
import { toEps, toSvg, toVectorPdf, traceMask, vectorizeColor, vectorizeLineArt } from '../vector';
import { PORTRAIT_PRINT_SPECS } from '../../files';

// A red disc with a white "highlight" inside, on a plain off-white background.
async function discFixture(size = 400): Promise<Buffer> {
  const svg = `<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fbfbf9"/><circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.3}" fill="#d22" stroke="#111" stroke-width="8"/><circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.08}" fill="#ffffff"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// Black ring line art (one shape with a hole).
async function ringFixture(w = 600, h = 800): Promise<Buffer> {
  const svg = `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#fff"/><circle cx="${w / 2}" cy="${h / 2}" r="200" fill="none" stroke="#000" stroke-width="24"/><rect x="60" y="60" width="80" height="80" fill="none" stroke="#000" stroke-width="10"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

describe('size specs at 300 DPI', () => {
  it('pairs the dimensions printed in both languages, including fractional sizes', () => {
    expect(podSize('TOTE', 'ka')).toBe('12 × 12 დიუმი (30.48 × 30.48 სმ)');
    expect(podSize('TOTE', 'en')).toBe('12 × 12 in (30.48 × 30.48 cm)');
    expect(podSize('MUG_11OZ', 'en')).toBe('9 × 3.5 in (22.86 × 8.89 cm)');
    expect(podSize('MUG_15OZ', 'en')).toBe('9.5 × 4 in (24.13 × 10.16 cm)');
    expect(podSize('TSHIRT', 'en')).toBe('15 × 18 in (38.1 × 45.72 cm)');
    expect(paperSize('LETTER', 'ka')).toBe('8.5 × 11 დიუმი (21.59 × 27.94 სმ)');
    expect(paperSize('A4', 'en')).toBe('21 × 29.7 cm');
    expect(printMeasurement('en', 2.2)).toBe('2.2 in (5.59 cm)');
    expect(PORTRAIT_PRINT_SPECS.find(s => s.ratioId === '11x14')?.fitsEn)
      .toBe('28×35.5 cm; 11 × 14 in (27.94 × 35.56 cm)');
    // 4800×7200 px = 16 × 24 in at 300 DPI; bigger frames carry their real DPI.
    expect(PORTRAIT_PRINT_SPECS.find(s => s.ratioId === '2x3')?.fitsEn)
      .toBe('20×30, 40×60 cm; 4 × 6 in (10.16 × 15.24 cm); 8 × 12 in (20.32 × 30.48 cm); 16 × 24 in (40.64 × 60.96 cm); 60×90 cm (~203 DPI)');
    expect(PORTRAIT_PRINT_SPECS.find(s => s.ratioId === '2x3')?.fitsKa).not.toMatch(/24 × 36|24×36/);
  });

  it('matches the published POD templates', () => {
    expect(DPI).toBe(300);
    expect(POD_SPECS.TSHIRT).toMatchObject({ widthPx: 4500, heightPx: 5400, transparent: true });
    expect(POD_SPECS.MUG_11OZ).toMatchObject({ widthPx: 2700, heightPx: 1050 });
    expect(POD_SPECS.MUG_15OZ).toMatchObject({ widthPx: 2850, heightPx: 1200 });
    expect(POD_SPECS.TOTE).toMatchObject({ widthPx: 3600, heightPx: 3600, transparent: true });
    expect(PAPER.LETTER).toMatchObject({ widthPx: 2550, heightPx: 3300 });
    expect(PAPER.A4).toMatchObject({ widthPx: 2480, heightPx: 3508 });
    expect(px(3)).toBe(STICKER.sizePx);
  });

  it('lists A1–A5 and ships every gallery-wall ratio at 300 DPI', () => {
    expect(ISO_A_SIZES.map((s) => s.id)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
    expect(ISO_A_SIZES.find((s) => s.id === 'A2')).toMatchObject({ wPx: 4961, hPx: 7016 });
    const ratios = Object.fromEntries(PORTRAIT_PRINT_SPECS.map((s) => [s.ratioId, s]));
    expect(Object.keys(ratios)).toEqual(['2x3', '3x4', '4x5', 'ISO', '11x14']);
    expect(ratios['2x3'].widthPx / ratios['2x3'].heightPx).toBeCloseTo(2 / 3, 3);
    expect(ratios['3x4'].widthPx / ratios['3x4'].heightPx).toBeCloseTo(3 / 4, 3);
    expect(ratios['4x5'].widthPx / ratios['4x5'].heightPx).toBeCloseTo(4 / 5, 3);
    expect(ratios['11x14']).toMatchObject({ widthPx: px(11), heightPx: px(14) });
    expect(ratios.ISO).toMatchObject({ widthPx: 4961, heightPx: 7016 });
  });
});

describe('transparent cut-out', () => {
  it('removes the plain background but keeps light areas inside the design', async () => {
    const out = await removePlainBackground(await discFixture());
    const { data, info } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
    expect(alpha(2, 2)).toBe(0); // corner background
    expect(alpha(200, 120)).toBe(255); // red body (inside the outline)
    expect(alpha(200, 200)).toBe(255); // white highlight inside the disc stays
    const stats = await alphaStats(out);
    expect(stats.transparent).toBeGreaterThan(0.5);
    expect(stats.partial).toBeGreaterThan(0); // soft edge
  });

  it('centres the design on a transparent 300 DPI canvas of the target size', async () => {
    const out = await placeOnCanvas(await removePlainBackground(await discFixture()), 900, 1080);
    const meta = await sharp(out).metadata();
    expect(meta).toMatchObject({ width: 900, height: 1080, hasAlpha: true, density: 300 });
    const { data } = await sharp(out).raw().toBuffer({ resolveWithObject: true });
    expect(data[3]).toBe(0); // top-left corner transparent: nothing cut at the edge
  });
});

describe('sticker sheet', () => {
  it('fits 12 stickers on one Letter and one A4 page within the margins', () => {
    for (const paper of ['LETTER', 'A4'] as const) {
      const { cols, rows, slots } = stickerSheetLayout(12, paper);
      expect(cols * rows).toBeGreaterThanOrEqual(12);
      expect(new Set(slots.map((s) => s.page))).toEqual(new Set([0]));
      for (const s of slots) {
        expect(s.xIn).toBeGreaterThanOrEqual(STICKER.marginIn - 1e-9);
        expect(s.xIn + s.sizeIn).toBeLessThanOrEqual(PAPER[paper].wIn - STICKER.marginIn + 1e-9);
        expect(s.yIn + s.sizeIn).toBeLessThanOrEqual(PAPER[paper].hIn - STICKER.marginIn + 1e-9);
      }
    }
    expect(stickerSheetLayout(30, 'LETTER').slots.at(-1)!.page).toBeGreaterThan(0);
  });

  it('adds a white offset and a magenta cut line, and builds a PDF', async () => {
    const sticker = await placeOnCanvas(await removePlainBackground(await discFixture()), STICKER.sizePx, STICKER.sizePx);
    const cut = await dieCut(sticker);
    const { data, info } = await sharp(cut).raw().toBuffer({ resolveWithObject: true });
    let magenta = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] === 236 && data[i + 1] === 0 && data[i + 2] === 140 && data[i + 3] === 255) magenta++;
    expect(info.width).toBe(STICKER.sizePx);
    expect(magenta).toBeGreaterThan(100);
    const pdf = await PDFDocument.load(await buildStickerSheetPdf([cut, cut, cut], 'A4', 'Test'));
    expect(pdf.getPageCount()).toBe(1);
    expect(Math.round(pdf.getPage(0).getWidth())).toBe(595);
  });
});

describe('coloring book', () => {
  it('clamps the page count and estimates images, minutes and cost', () => {
    expect(clampPageCount(undefined)).toBe(30);
    expect(clampPageCount(80)).toBe(50);
    expect(clampPageCount(3)).toBe(10);
    const e40 = coloringBookEstimate(40, 3);
    expect(e40).toMatchObject({ pages: 40, images: 49 });
    expect(e40.minutes).toBeGreaterThanOrEqual(Math.ceil(49 / 2));
    expect(e40.usd).toBeGreaterThan(coloringBookEstimate(30, 3).usd);
    expect(e40.usd).toBeLessThan(5);
  });

  it('cleans line art to pure black and white at print size', async () => {
    const grey = await sharp(Buffer.from('<svg width="200" height="300" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#f2f2f2"/><circle cx="100" cy="150" r="60" fill="none" stroke="#333" stroke-width="6"/><rect x="20" y="20" width="40" height="40" fill="#bbb"/></svg>')).png().toBuffer();
    const out = await cleanLineArt(grey, 750, 1000);
    const { data, info } = await sharp(out).grayscale().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([750, 1000]);
    expect(new Set(data).size).toBeLessThanOrEqual(2);
  });
});

describe('vector output', () => {
  it('traces a ring as an outline plus a hole', () => {
    const w = 20, h = 20;
    const mask = new Uint8Array(w * h);
    for (let y = 4; y < 16; y++) for (let x = 4; x < 16; x++) mask[y * w + x] = x < 7 || x > 12 || y < 7 || y > 12 ? 1 : 0;
    const loops = traceMask(mask, w, h);
    expect(loops).toHaveLength(2);
  });

  it('writes SVG, EPS and a vector PDF for a coloring page', async () => {
    const art = await vectorizeLineArt(await ringFixture());
    expect([art.width, art.height]).toEqual([600, 800]);
    const svg = toSvg(art, 'Ring');
    expect(svg).toContain('viewBox="0 0 600 800"');
    expect((svg.match(/<path /g) ?? []).length).toBeGreaterThan(0);
    expect((art.paths[0].d.match(/M/g) ?? []).length).toBeGreaterThanOrEqual(4); // 2 shapes x (outline + hole)
    const eps = toEps(art, 'Ring');
    expect(eps.startsWith('%!PS-Adobe-3.0 EPSF-3.0')).toBe(true);
    expect(eps).toContain(`%%BoundingBox: 0 0 ${Math.ceil(600 * 0.24)} ${Math.ceil(800 * 0.24)}`);
    expect(eps).toMatch(/curveto/);
    expect(eps.trim().endsWith('%%EOF')).toBe(true);
    const pdf = await PDFDocument.load(await toVectorPdf(art, { wPt: PAPER.LETTER.wPt, hPt: PAPER.LETTER.hPt }));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getWidth()).toBe(612);
  });

  it('vectorizes a colour sticker into colour layers plus a cut line', async () => {
    const sticker = await placeOnCanvas(await removePlainBackground(await discFixture()), 900, 900);
    const art = await vectorizeColor(sticker, { colors: 4, cutOffsetPx: 37 });
    expect(art.paths.length).toBeGreaterThanOrEqual(2);
    expect(art.paths.some((p) => p.stroke === '#ec008c')).toBe(true);
    expect(toSvg(art)).toContain('viewBox="0 0 900 900"');
  });
});
