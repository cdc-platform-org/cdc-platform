// Trace core v2: Bezier fitting flattened to polylines, thin strokes as ONE centre line on the ENGRAVE_LINE layer,
// and the new layer in every file format. Synthetic pictures only; no database, no network.
import sharp from 'sharp';
import { fitPolyline } from '../bezier';
import { vectorizeImage } from '../index';
import { toDxf } from '../dxfWriter';
import { toSvg } from '../svgWriter';
import { DEFAULT_PARAMS, LAYER_ENGRAVE, LAYER_ENGRAVE_LINE, type CncParams, type Pt, type VectorDrawing } from '../types';
import { bbox } from '../geometry';

jest.setTimeout(120_000);

describe('fitPolyline', () => {
  const circle: Pt[] = Array.from({ length: 600 }, (_, i) => [50 + 40 * Math.cos((2 * Math.PI * i) / 600), 50 + 40 * Math.sin((2 * Math.PI * i) / 600)]);

  it('replaces 600 circle points with a few dozen, all within tolerance, as a closed ring', () => {
    const tol = 0.05;
    const out = fitPolyline(circle, tol, true);
    expect(out.length).toBeLessThan(120);
    expect(out.length).toBeGreaterThan(12);
    // The chords may cut a corner of the arc by at most `tol` (plus fitting error): every node lies on the circle.
    for (const [x, y] of out) expect(Math.abs(Math.hypot(x - 50, y - 50) - 40)).toBeLessThan(tol * 1.5);
    expect(out[out.length - 1]).not.toEqual(out[0]); // a ring has no repeated end point
  });

  it('keeps a sharp corner of an open line and keeps straight runs to few nodes', () => {
    const pts: Pt[] = [];
    for (let i = 0; i <= 100; i += 1) pts.push([i * 0.5, 0]);
    for (let i = 1; i <= 100; i += 1) pts.push([50, i * 0.5]);
    const out = fitPolyline(pts, 0.05, false);
    expect(out.length).toBeLessThan(12);
    expect(out.some(([x, y]) => Math.hypot(x - 50, y) < 0.05)).toBe(true);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
  });
});

// A wide dark blob (filled) and a thin dark line (a stroke) on white, as a photo-like grey picture.
const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400">
  <rect width="600" height="400" fill="#fff"/>
  <ellipse cx="170" cy="200" rx="110" ry="90" fill="#111"/>
  <path d="M340 90 C420 150 360 260 470 330" fill="none" stroke="#111" stroke-width="5" stroke-linecap="round"/>
</svg>`;
const params: CncParams = { ...DEFAULT_PARAMS, widthMm: 150, mode: 'ENGRAVE', cutShape: 'NONE' };
const layer = (d: VectorDrawing, name: string) => d.paths.filter((p) => p.layer === name);
let picture: Buffer;
beforeAll(async () => { picture = await sharp(Buffer.from(DRAWING)).png().toBuffer(); });

describe('strokes vs fills (photo, ENGRAVE)', () => {
  it('writes the thin line as one open centre line and the blob as a closed outline', async () => {
    const d = await vectorizeImage(picture, params, { kind: 'photo' });
    const lines = layer(d, LAYER_ENGRAVE_LINE);
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines.every((p) => !p.closed)).toBe(true);
    const fills = layer(d, LAYER_ENGRAVE);
    expect(fills.some((p) => p.closed)).toBe(true);
    // The centre line sits where the stroke is (right half of the picture), not on the blob (left half).
    const b = bbox(lines.flatMap((p) => p.points));
    expect(b.minX).toBeGreaterThan(75);
    expect(d.stats.layers.ENGRAVE_LINE.paths).toBe(lines.length);
  });

  it('strokes: false keeps every shape as a filled outline (the classic pipeline)', async () => {
    const d = await vectorizeImage(picture, { ...params, strokes: false }, { kind: 'photo' });
    expect(layer(d, LAYER_ENGRAVE_LINE)).toHaveLength(0);
    expect(layer(d, LAYER_ENGRAVE).length).toBeGreaterThanOrEqual(2);
  });

  it('stencil presets never get centre lines', async () => {
    const d = await vectorizeImage(picture, { ...params, mode: undefined }, { kind: 'photo' });
    expect(layer(d, LAYER_ENGRAVE_LINE)).toHaveLength(0);
  });
});

describe('the ENGRAVE_LINE layer in the files', () => {
  it('is a cyan layer in R12 and R2000 DXF and in the SVG', async () => {
    const d = await vectorizeImage(picture, params, { kind: 'photo' });
    for (const version of ['R12', 'R2000'] as const) {
      const dxf = toDxf(d, { version });
      expect(dxf).toContain('ENGRAVE_LINE');
      expect(dxf).not.toContain('SPLINE'); // plain polylines only: RDWorks and older controllers choke on SPLINE
    }
    expect(toDxf(d, { version: 'R2000' })).toContain('LWPOLYLINE');
    expect(toSvg(d)).toContain('inkscape:label="ENGRAVE_LINE"');
    expect(toSvg(d)).toContain('#00FFFF');
  });
});
