// Photo to CNC DXF, the CAM engine: the four material presets, outer cut offset, mirror, (0,0) anchoring, the dust
// filter, RDP node optimisation, duplicate / overlap cleanup, and the DXF R12 + R2000 files (structure, handles,
// layer colours). No database, no network.
import sharp from 'sharp';
import { vectorizeImage, toDxf, toLayerGeometry } from '../index';
import { DEFAULT_PARAMS, LAYER_CUT, LAYER_ENGRAVE, type CncParams, type VectorDrawing, type VectorPath } from '../types';
import { cleanupPaths } from '../optimize';
import { signedArea } from '../geometry';

// Deliberately asymmetric (a big eye on the LEFT), with a sprinkle of dust specks.
const SPECKS = Array.from({ length: 14 }, (_, i) => `<circle cx="${30 + i * 25}" cy="${470 - (i % 3) * 8}" r="2.2" fill="#000"/>`).join('');
const FACE = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500"><rect width="400" height="500" fill="#fff"/>
  <circle cx="200" cy="240" r="140" fill="none" stroke="#000" stroke-width="36"/>
  <circle cx="140" cy="200" r="34" fill="#000"/><circle cx="255" cy="205" r="14" fill="#000"/>
  <path d="M140 300 Q200 350 260 300" fill="none" stroke="#000" stroke-width="16" stroke-linecap="round"/>${SPECKS}</svg>`;

const wood: CncParams = { ...DEFAULT_PARAMS, widthMm: 100 };
let photo: Buffer;
beforeAll(async () => { photo = await sharp(Buffer.from(FACE)).png().toBuffer(); });

const allPoints = (d: VectorDrawing) => d.paths.flatMap((p) => p.points);
const layerOf = (d: VectorDrawing, layer: string) => d.paths.filter((p) => p.layer === layer);
function centroidX(paths: VectorPath[]): number {
  const pts = paths.flatMap((p) => p.points);
  return pts.reduce((s, p) => s + p[0], 0) / pts.length;
}

describe('material presets', () => {
  it('wood / plywood and metal / plasma cut everything (stencil), plasma with fewer, bolder nodes', async () => {
    const plywood = await vectorizeImage(photo, wood);
    const plasma = await vectorizeImage(photo, { ...wood, preset: 'METAL_PLASMA', detail: 4, smoothing: 6, bridgeMm: 3, minSpeckleMm2: 4, toleranceMm: 0.15 });
    for (const d of [plywood, plasma]) expect(new Set(d.paths.map((p) => p.layer))).toEqual(new Set([LAYER_CUT]));
    expect(plasma.stats.points).toBeLessThan(plywood.stats.points);
    expect(plasma.stats.bridges).toBeGreaterThanOrEqual(2);
  });

  it('leather / acrylic and CNC V-carve engrave the portrait and cut one outer contour', async () => {
    for (const preset of ['LEATHER_ACRYLIC', 'CNC_VCARVE'] as const) {
      const d = await vectorizeImage(photo, { ...wood, preset, cutShape: 'RECT' });
      expect(layerOf(d, LAYER_CUT)).toHaveLength(1);
      expect(layerOf(d, LAYER_ENGRAVE).length).toBeGreaterThanOrEqual(4);
      expect(d.stats.layers.ENGRAVE.paths).toBe(layerOf(d, LAYER_ENGRAVE).length);
      expect(d.stats.layers.CUT.nodes + d.stats.layers.ENGRAVE.nodes).toBe(d.stats.points);
    }
  });
});

describe('size, origin, offset and mirror', () => {
  it('anchors every file at (0,0) and keeps the artwork at the asked width; the frame adds 2 x offset', async () => {
    const plain = await vectorizeImage(photo, wood);
    expect(plain.widthMm).toBe(100);
    expect(plain.artworkWidthMm).toBe(100);
    const framed = await vectorizeImage(photo, { ...wood, preset: 'LEATHER_ACRYLIC', cutShape: 'RECT', offsetMm: 5 });
    expect(framed.artworkWidthMm).toBe(100);
    expect(framed.widthMm).toBeCloseTo(110, 1);
    expect(framed.heightMm).toBeCloseTo(framed.artworkHeightMm + 10, 1);
    for (const d of [plain, framed]) {
      const pts = allPoints(d);
      expect(Math.min(...pts.map((p) => p[0]))).toBeGreaterThanOrEqual(0);
      expect(Math.min(...pts.map((p) => p[1]))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...pts.map((p) => p[0]))).toBeLessThanOrEqual(d.widthMm + 1e-6);
    }
    const frame = layerOf(framed, LAYER_CUT)[0].points;
    expect(Math.min(...frame.map((p) => p[0]))).toBeCloseTo(0, 3); // the frame IS the outer edge, so it starts at 0
    expect(Math.min(...frame.map((p) => p[1]))).toBeCloseTo(0, 3);
  });

  it('a larger outer offset grows the silhouette contour (medallions, keychains)', async () => {
    const near = await vectorizeImage(photo, { ...wood, preset: 'LEATHER_ACRYLIC', cutShape: 'SILHOUETTE', offsetMm: 2 });
    const far = await vectorizeImage(photo, { ...wood, preset: 'LEATHER_ACRYLIC', cutShape: 'SILHOUETTE', offsetMm: 8 });
    const area = (d: VectorDrawing) => Math.abs(signedArea(layerOf(d, LAYER_CUT)[0].points));
    expect(area(far)).toBeGreaterThan(area(near) * 1.1);
  });

  it('can add an outer cut contour to a stencil preset too', async () => {
    const d = await vectorizeImage(photo, { ...wood, cutShape: 'OVAL', offsetMm: 4 });
    const closedCuts = layerOf(d, LAYER_CUT).filter((p) => p.closed);
    const biggest = Math.max(...closedCuts.map((p) => Math.abs(signedArea(p.points))));
    expect(biggest).toBeGreaterThan(d.artworkWidthMm * d.artworkHeightMm);
  });

  it('mirror mode flips left-right: the big left eye ends up on the right', async () => {
    const leather = { ...wood, preset: 'LEATHER_ACRYLIC' as const, cutShape: 'RECT' as const };
    const normal = await vectorizeImage(photo, leather);
    const mirrored = await vectorizeImage(photo, { ...leather, mirror: true });
    expect(mirrored.widthMm).toBeCloseTo(normal.widthMm, 3);
    const cxN = centroidX(layerOf(normal, LAYER_ENGRAVE));
    const cxM = centroidX(layerOf(mirrored, LAYER_ENGRAVE));
    expect(cxN).toBeLessThan(normal.widthMm / 2); // the heavy eye pulls the ink to the left...
    expect(cxM).toBeGreaterThan(mirrored.widthMm / 2); // ...and to the right when mirrored
    expect(cxM).toBeCloseTo(normal.widthMm - cxN, 0);
  });
});

describe('review fixes: edge silhouette, bounded work, cut order, thin rings', () => {
  it('a silhouette offset also grows past the photo edge (shoulders running off the picture)', async () => {
    const bust = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="#fff"/><circle cx="150" cy="110" r="60" fill="#000"/><rect x="60" y="190" width="180" height="110" fill="#000"/></svg>')).png().toBuffer();
    const d = await vectorizeImage(bust, { ...wood, preset: 'LEATHER_ACRYLIC', cutShape: 'SILHOUETTE', offsetMm: 5 });
    // The ink touches the bottom edge, so the cut contour must reach 5 mm below the artwork: the frame defines y=0.
    expect(d.heightMm).toBeGreaterThan(d.artworkHeightMm + 4);
  });

  it('the largest offset at the smallest width stays fast (the dilation is bounded)', async () => {
    const t0 = Date.now();
    await vectorizeImage(photo, { ...wood, widthMm: 20, detail: 10, preset: 'LEATHER_ACRYLIC', cutShape: 'SILHOUETTE', offsetMm: 30 });
    expect(Date.now() - t0).toBeLessThan(5000);
  });

  it('writes the outer frame LAST, after the engraving and interior cuts', async () => {
    for (const d of [
      await vectorizeImage(photo, { ...wood, preset: 'LEATHER_ACRYLIC', cutShape: 'RECT' }),
      await vectorizeImage(photo, { ...wood, cutShape: 'OVAL' }),
    ]) {
      const last = d.paths[d.paths.length - 1];
      expect(last.layer).toBe(LAYER_CUT);
      expect(last.closed).toBe(true);
      const area = Math.abs(signedArea(last.points));
      for (const p of d.paths.filter((x) => x.closed)) expect(Math.abs(signedArea(p.points))).toBeLessThanOrEqual(area);
    }
  });

  it('keeps both outlines of a thin ring even with a wide node tolerance', () => {
    const circle = (r: number, ccw: boolean) => Array.from({ length: 64 }, (_, i) => { const a = (ccw ? 1 : -1) * (i / 64) * 2 * Math.PI; return [20 + r * Math.cos(a), 20 + r * Math.sin(a)] as [number, number]; });
    const out = cleanupPaths([
      { layer: LAYER_ENGRAVE, closed: true, points: circle(10, true) },
      { layer: LAYER_ENGRAVE, closed: true, points: circle(9.7, false) }, // the hole, 0.3 mm inside
    ], 0.5);
    expect(out.duplicatesRemoved).toBe(0);
    expect(out.paths).toHaveLength(2);
  });
});

describe('cleanup and optimisation', () => {
  it('the dust filter drops the specks; a bigger minimum area drops more', async () => {
    const keep = await vectorizeImage(photo, { ...wood, detail: 10, minSpeckleMm2: 0 });
    const filtered = await vectorizeImage(photo, { ...wood, detail: 10, minSpeckleMm2: 5 });
    expect(filtered.stats.specksRemoved).toBeGreaterThan(keep.stats.specksRemoved);
    expect(filtered.paths.length).toBeLessThan(keep.paths.length);
  });

  it('RDP node optimisation: a larger tolerance writes fewer nodes, far fewer than the pixel staircase', async () => {
    const tight = await vectorizeImage(photo, { ...wood, toleranceMm: 0.01 });
    const loose = await vectorizeImage(photo, { ...wood, toleranceMm: 0.4 });
    expect(loose.stats.points).toBeLessThan(tight.stats.points);
    expect(tight.stats.rawPoints).toBeGreaterThan(tight.stats.points * 3);
  });

  it('removes duplicate paths and engrave lines lying on a cut line, and joins touching pieces', () => {
    const square: Array<[number, number]> = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const paths: VectorPath[] = [
      { layer: LAYER_CUT, closed: true, points: square },
      { layer: LAYER_CUT, closed: true, points: [...square.slice(2), ...square.slice(0, 2)] }, // same square, other start
      { layer: LAYER_ENGRAVE, closed: true, points: square.slice().reverse() }, // engraving on the cut line
      { layer: LAYER_CUT, closed: false, points: [[20, 0], [30, 0]] },
      { layer: LAYER_CUT, closed: false, points: [[30, 0], [30, 10], [30, 10]] }, // touches the piece above, repeated node
      { layer: LAYER_CUT, closed: false, points: [[50, 0], [60, 0]] },
    ];
    const out = cleanupPaths(paths, 0.05);
    expect(out.duplicatesRemoved).toBe(2);
    expect(out.joinedSegments).toBe(1);
    expect(out.paths).toHaveLength(3);
    expect(out.paths.some((p) => !p.closed && p.points.length === 3)).toBe(true); // [20,0]-[30,0]-[30,10], no repeat
    expect(out.paths.filter((p) => p.layer === LAYER_ENGRAVE)).toHaveLength(0);
  });
});

/** Group code / value pairs of a DXF file (strict: integer codes, even line count, EOF last). */
function pairsOf(text: string): Array<[number, string]> {
  const rows = text.split('\r\n');
  if (rows[rows.length - 1] === '') rows.pop();
  expect(rows.length % 2).toBe(0);
  const pairs: Array<[number, string]> = [];
  for (let i = 0; i < rows.length; i += 2) {
    expect(rows[i]).toMatch(/^-?\d+$/);
    pairs.push([Number(rows[i]), rows[i + 1]]);
  }
  expect(pairs[pairs.length - 1]).toEqual([0, 'EOF']);
  return pairs;
}

describe('DXF R12 and R2000', () => {
  let drawing: VectorDrawing;
  beforeAll(async () => { drawing = await vectorizeImage(photo, { ...wood, preset: 'LEATHER_ACRYLIC', cutShape: 'OVAL' }); });

  it('R12: AC1009, POLYLINE + VERTEX + SEQEND per path, no handles, both layers with their colours', () => {
    const text = toDxf(drawing, { version: 'R12' });
    const pairs = pairsOf(text);
    expect(pairs).toContainEqual([1, 'AC1009']);
    expect(text).not.toContain('LWPOLYLINE');
    const count = (type: string) => pairs.filter(([c, v]) => c === 0 && v === type).length;
    expect(count('POLYLINE')).toBe(drawing.paths.length);
    expect(count('SEQEND')).toBe(drawing.paths.length);
    expect(count('VERTEX')).toBe(drawing.stats.points);
    expect(pairs.some(([c]) => c === 5)).toBe(false);
    const layerColour = (name: string) => { const i = pairs.findIndex(([c, v], k) => c === 2 && v === name && pairs[k - 1][1] === 'LAYER'); return pairs[i + 2]; };
    expect(layerColour(LAYER_CUT)).toEqual([62, '1']);
    expect(layerColour(LAYER_ENGRAVE)).toEqual([62, '5']);
  });

  it('R2000: AC1015 in mm, unique handles below $HANDSEED, entities owned by *Model_Space, true colours, OBJECTS root', () => {
    const text = toDxf(drawing, { version: 'R2000' });
    const pairs = pairsOf(text);
    expect(pairs).toContainEqual([1, 'AC1015']);
    const insunits = pairs.findIndex(([c, v]) => c === 9 && v === '$INSUNITS');
    expect(pairs[insunits + 1]).toEqual([70, '4']);
    const seedAt = pairs.findIndex(([c, v]) => c === 9 && v === '$HANDSEED') + 1;
    const handles = pairs.filter(([c], k) => (c === 5 || c === 105) && k !== seedAt).map(([, v]) => parseInt(v, 16));
    expect(new Set(handles).size).toBe(handles.length);
    const seed = parseInt(pairs[seedAt][1], 16);
    expect(Math.max(...handles)).toBeLessThan(seed);
    // The *Model_Space block record's handle owns every LWPOLYLINE.
    const msName = pairs.findIndex(([c, v], k) => c === 2 && v === '*Model_Space' && pairs.slice(Math.max(0, k - 6), k).some(([, t]) => t === 'BLOCK_RECORD'));
    const msHandle = pairs.slice(0, msName).reverse().find(([c]) => c === 5)![1];
    const owners = pairs.map(([c, v], k) => (c === 0 && v === 'LWPOLYLINE' ? pairs[k + 2] : null)).filter(Boolean);
    expect(owners).toHaveLength(drawing.paths.length);
    expect(owners.every((o) => o![0] === 330 && o![1] === msHandle)).toBe(true);
    expect(pairs).toContainEqual([420, String(0xff0000)]);
    expect(pairs).toContainEqual([420, String(0x0000ff)]);
    for (const section of ['HEADER', 'CLASSES', 'TABLES', 'BLOCKS', 'ENTITIES', 'OBJECTS']) expect(pairs).toContainEqual([2, section]);
    for (const table of ['VPORT', 'LTYPE', 'LAYER', 'STYLE', 'VIEW', 'UCS', 'APPID', 'DIMSTYLE', 'BLOCK_RECORD']) expect(pairs).toContainEqual([2, table]);
  });

  it('layer geometry for the Pre-Flight view carries both layers in the drawing size', () => {
    const g = toLayerGeometry(drawing);
    expect(g.widthMm).toBe(drawing.widthMm);
    expect((g.cut.match(/M/g) ?? []).length).toBe(layerOf(drawing, LAYER_CUT).length);
    expect((g.engrave.match(/M/g) ?? []).length).toBe(layerOf(drawing, LAYER_ENGRAVE).length);
    expect(g.cut + g.engrave).toMatch(/^[MLZ0-9. -]+$/); // numbers and path commands only
  });
});
