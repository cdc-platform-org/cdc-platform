// Photo to CNC DXF, wood portrait: one real silhouette CUT + the face on ENGRAVE (params.mode override), not a
// through-cut stencil held by bridges. The picture is a synthetic "person" (soft shaded face, dark hair, glasses,
// shoulders running off the bottom) on a white background, like the studio's whitened photos. No database, no network.
import sharp from 'sharp';
import { vectorizeImage } from '../index';
import { DEFAULT_PARAMS, LAYER_CUT, LAYER_ENGRAVE, normalizeParams, type CncParams, type VectorDrawing } from '../types';
import { bbox, signedArea } from '../geometry';

const PERSON = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="600">
  <defs>
    <radialGradient id="skin" cx="45%" cy="40%" r="65%"><stop offset="0" stop-color="#f1d2bb"/><stop offset="0.7" stop-color="#c99b7e"/><stop offset="1" stop-color="#8d6350"/></radialGradient>
    <linearGradient id="coat" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2d4a63"/><stop offset="1" stop-color="#16273a"/></linearGradient>
  </defs>
  <rect width="500" height="600" fill="#fff"/>
  <path d="M60 600 C70 470 150 430 250 430 C350 430 430 470 440 600 Z" fill="url(#coat)"/>
  <path d="M120 300 C100 150 180 60 250 60 C330 60 400 150 380 300 C370 250 340 190 250 190 C160 190 130 250 120 300 Z" fill="#2a1a12"/>
  <ellipse cx="250" cy="290" rx="105" ry="135" fill="url(#skin)"/>
  <path d="M150 230 C180 170 320 170 350 230 C320 200 180 200 150 230 Z" fill="#2a1a12"/>
  <ellipse cx="205" cy="270" rx="30" ry="20" fill="none" stroke="#1b1b1b" stroke-width="7"/>
  <ellipse cx="295" cy="270" rx="30" ry="20" fill="none" stroke="#1b1b1b" stroke-width="7"/>
  <path d="M235 270 L265 270" stroke="#1b1b1b" stroke-width="6"/>
  <circle cx="205" cy="270" r="8" fill="#241611"/><circle cx="295" cy="270" r="8" fill="#241611"/>
  <path d="M215 360 Q250 385 285 360" fill="none" stroke="#7a2b2b" stroke-width="9" stroke-linecap="round"/>
  <path d="M250 285 L240 335 L262 335" fill="none" stroke="#7d5a46" stroke-width="5"/>
</svg>`;

// A photo trace takes seconds on a loaded machine (CLAHE, XDoG, supersampling); the default 20 s is too tight for several per test.
jest.setTimeout(120_000);

const wood: CncParams = { ...DEFAULT_PARAMS, widthMm: 150, mode: 'ENGRAVE', cutShape: 'SILHOUETTE', offsetMm: 3 };
let person: Buffer;
beforeAll(async () => { person = await sharp(Buffer.from(PERSON)).png().toBuffer(); });

const layer = (d: VectorDrawing, name: string) => d.paths.filter((p) => p.layer === name);

describe('params.mode', () => {
  it('is validated and optional', () => {
    const none = normalizeParams({ preset: 'WOOD_CUT' });
    expect(none.ok && none.value.mode).toBeUndefined();
    const engrave = normalizeParams({ preset: 'WOOD_CUT', mode: 'ENGRAVE' });
    expect(engrave.ok && engrave.value.mode).toBe('ENGRAVE');
    expect(normalizeParams({ mode: '' }).ok).toBe(true);
    expect(normalizeParams({ mode: 'CARVE' }).ok).toBe(false);
  });
});

describe('wood portrait: silhouette CUT + engraved face', () => {
  it('cuts exactly one outline, engraves the details and uses no bridges', async () => {
    const d = await vectorizeImage(person, wood, { kind: 'photo' });
    expect(layer(d, LAYER_CUT)).toHaveLength(1);
    expect(layer(d, LAYER_CUT)[0].closed).toBe(true);
    expect(layer(d, LAYER_ENGRAVE).length).toBeGreaterThanOrEqual(3);
    expect(d.stats.bridges).toBe(0);
    expect(d.stats.layers.CUT.paths).toBe(1);
  });

  it('the CUT line follows the person (hair and shoulders), not the picture rectangle, and encloses the engraving', async () => {
    const d = await vectorizeImage(person, wood, { kind: 'photo' });
    const cut = layer(d, LAYER_CUT)[0].points;
    const box = bbox(cut);
    // A rectangle would fill its bounding box; the white corners beside the head and shoulders are outside the outline.
    expect(Math.abs(signedArea(cut)) / ((box.maxX - box.minX) * (box.maxY - box.minY))).toBeLessThan(0.85);
    const inner = bbox(layer(d, LAYER_ENGRAVE).flatMap((p) => p.points));
    expect(box.minX).toBeLessThanOrEqual(inner.minX);
    expect(box.minY).toBeLessThanOrEqual(inner.minY);
    expect(box.maxX).toBeGreaterThanOrEqual(inner.maxX);
    expect(box.maxY).toBeGreaterThanOrEqual(inner.maxY);
  });

  it('the shoulders stay inside the outline even when the neck is separated from them by a thin white gap', async () => {
    // The face ends at y = 425 and the coat starts at y = 430: two separate pieces, the coat being the smaller one.
    const d = await vectorizeImage(person, wood, { kind: 'photo' });
    const cut = bbox(layer(d, LAYER_CUT)[0].points);
    const coatBottomLeft = bbox(layer(d, LAYER_ENGRAVE).flatMap((p) => p.points));
    expect(cut.maxY - cut.minY).toBeGreaterThan((coatBottomLeft.maxY - coatBottomLeft.minY) * 0.97);
    expect(cut.minX).toBeLessThanOrEqual(coatBottomLeft.minX + 1e-6);
  });

  it('a larger offset grows the outline (the file itself is as wide as the picture, so the CUT line is measured)', async () => {
    const width = (offsetMm: number) => vectorizeImage(person, { ...wood, offsetMm }, { kind: 'photo' }).then((d) => { const b = bbox(layer(d, LAYER_CUT)[0].points); return b.maxX - b.minX; });
    expect(await width(9)).toBeGreaterThan((await width(2)) + 8);
  });

  it('a photo without a white background still gets one CUT outline (the outline of the ink)', async () => {
    const framed = await sharp(person).flatten({ background: '#fff' }).composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="500" height="600"><rect width="500" height="600" fill="#9aa7b5" fill-opacity="0.9"/></svg>`), blend: 'multiply' }]).png().toBuffer();
    const d = await vectorizeImage(framed, wood, { kind: 'photo' });
    expect(layer(d, LAYER_CUT)).toHaveLength(1);
  });
});

describe('the mode override works both ways', () => {
  it('without a mode, wood keeps cutting every shape (text, drawings and logos are parts)', async () => {
    const d = await vectorizeImage(person, { ...DEFAULT_PARAMS, widthMm: 150 }, { kind: 'photo' });
    expect(new Set(d.paths.map((p) => p.layer))).toEqual(new Set([LAYER_CUT]));
  });

  it('STENCIL on an engraving material cuts through with bridges', async () => {
    const d = await vectorizeImage(person, { ...DEFAULT_PARAMS, widthMm: 150, preset: 'LEATHER_ACRYLIC', mode: 'STENCIL', cutShape: 'NONE' }, { kind: 'photo' });
    expect(layer(d, LAYER_ENGRAVE)).toHaveLength(0);
    expect(d.stats.bridges).toBeGreaterThan(0);
  });
});
