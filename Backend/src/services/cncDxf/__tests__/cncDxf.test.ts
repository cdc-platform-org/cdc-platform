// Photo to CNC DXF: the pipeline on a synthetic portrait (a dark ring face with eyes and a mouth), the stencil and
// engrave presets, the DXF / SVG files, and parameter validation. No database, no network.
import sharp from 'sharp';
import { vectorizeImage, toDxf, toSvg, toJpg, InvalidImageError } from '../index';
import { JPG_MIN_WIDTH_PX, jpgSize } from '../jpgWriter';
import { normalizeParams, DEFAULT_PARAMS, LAYER_CUT, LAYER_ENGRAVE, type CncParams, type VectorDrawing } from '../types';
import { carveGaps, signedArea, simplifyClosed, resampleClosed, perimeter } from '../geometry';
import { cleanMask, groupLoops, traceLoops, type Mask } from '../trace';

const FACE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500">
  <rect width="400" height="500" fill="#fff"/>
  <circle cx="200" cy="250" r="150" fill="none" stroke="#000" stroke-width="40"/>
  <circle cx="150" cy="210" r="22" fill="#000"/><circle cx="250" cy="210" r="22" fill="#000"/>
  <path d="M140 300 Q200 360 260 300" fill="none" stroke="#000" stroke-width="16" stroke-linecap="round"/>
</svg>`;

const base: CncParams = { ...DEFAULT_PARAMS, widthMm: 100 }; // wood / plywood stencil, no outer frame
let photo: Buffer;
beforeAll(async () => { photo = await sharp(Buffer.from(FACE_SVG)).png().toBuffer(); });

/** A strict little DXF reader: group-code/value pairs, entity list with layer, flag and vertices. */
function readDxf(text: string) {
  const rows = text.split(/\r?\n/);
  if (rows[rows.length - 1] === '') rows.pop();
  expect(rows.length % 2).toBe(0);
  const pairs: Array<[number, string]> = [];
  for (let i = 0; i < rows.length; i += 2) {
    const code = Number(rows[i]);
    expect(Number.isInteger(code)).toBe(true);
    pairs.push([code, rows[i + 1]]);
  }
  expect(pairs[pairs.length - 1]).toEqual([0, 'EOF']);
  const entities: Array<{ type: string; layer: string; closed: boolean; declared: number; vertices: Array<[number, number]> }> = [];
  let inEntities = false;
  let current: (typeof entities)[number] | null = null;
  for (let i = 0; i < pairs.length; i += 1) {
    const [code, value] = pairs[i];
    if (code === 2 && value === 'ENTITIES' && pairs[i - 1][1] === 'SECTION') inEntities = true;
    else if (code === 0 && value === 'ENDSEC') { inEntities = false; current = null; }
    else if (inEntities && code === 0) { current = { type: value, layer: '', closed: false, declared: 0, vertices: [] }; entities.push(current); }
    else if (inEntities && current) {
      if (code === 8) current.layer = value;
      else if (code === 70) current.closed = (Number(value) & 1) === 1;
      else if (code === 90) current.declared = Number(value);
      else if (code === 10) current.vertices.push([Number(value), Number(pairs[i + 1][1])]);
    }
  }
  const layers = pairs.filter(([c], i) => c === 0 && pairs[i][1] === 'LAYER').length;
  return { entities, layerDefs: layers, pairs };
}

function fileFacts(drawing: VectorDrawing) {
  const dxf = readDxf(toDxf(drawing));
  expect(dxf.entities.every((e) => e.type === 'LWPOLYLINE')).toBe(true);
  expect(dxf.entities).toHaveLength(drawing.paths.length);
  for (const e of dxf.entities) {
    expect(e.declared).toBe(e.vertices.length); // the vertex count in group 90 matches
    expect(e.vertices.length).toBeGreaterThanOrEqual(2);
  }
  return dxf;
}

describe('wood / plywood cut preset', () => {
  let drawing: VectorDrawing;
  beforeAll(async () => { drawing = await vectorizeImage(photo, base); });

  it('cuts every shape on LAYER_CUT and keeps the picture inside the requested size', () => {
    expect(drawing.widthMm).toBe(100);
    expect(drawing.heightMm).toBeCloseTo(125, 0); // 400 x 500 photo
    expect(drawing.paths.length).toBeGreaterThan(3);
    expect(new Set(drawing.paths.map((p) => p.layer))).toEqual(new Set([LAYER_CUT]));
    for (const p of drawing.paths) for (const [x, y] of p.points) {
      expect(x).toBeGreaterThanOrEqual(-0.5); expect(x).toBeLessThanOrEqual(100.5);
      expect(y).toBeGreaterThanOrEqual(-0.5); expect(y).toBeLessThanOrEqual(drawing.heightMm + 0.5);
    }
  });

  it('bridges the ring so the middle of the face does not drop out: open pieces with gaps, and a bridge count', () => {
    expect(drawing.stats.bridges).toBeGreaterThanOrEqual(2);
    expect(drawing.paths.some((p) => !p.closed)).toBe(true);
    // The solid eyes have no island: they stay single closed contours.
    expect(drawing.paths.filter((p) => p.closed).length).toBeGreaterThanOrEqual(2);
  });

  it('through-cut wood: every bridge gap is at least 2.5 mm of uncut material (it does not snap on 3 mm plywood)', () => {
    const open = drawing.paths.filter((p) => !p.closed);
    expect(open.length).toBeGreaterThanOrEqual(4); // >= 2 bridges on the island ring and on the outer ring
    const starts = open.map((p) => p.points[0]);
    for (const p of open) {
      const end = p.points[p.points.length - 1];
      const gap = Math.min(...starts.map(([x, y]) => Math.hypot(x - end[0], y - end[1])));
      expect(gap).toBeGreaterThanOrEqual(2.3); // 2.8 mm bridge minus the chord / resampling slack
    }
  });

  it('writes a DXF with one LWPOLYLINE per path, the CUT layer defined, and closed flags that match', () => {
    const dxf = fileFacts(drawing);
    expect(dxf.layerDefs).toBe(3); // 0, CUT, ENGRAVE
    expect(dxf.entities.filter((e) => e.closed)).toHaveLength(drawing.paths.filter((p) => p.closed).length);
    expect(dxf.entities.every((e) => e.layer === LAYER_CUT)).toBe(true);
    const text = toDxf(drawing);
    expect(text).toContain('AC1015');
    expect(text).toContain('LWPOLYLINE');
  });

  it('a larger bridge leaves bigger gaps (less cut length) and a smaller size scales the whole drawing', async () => {
    const wide = await vectorizeImage(photo, { ...base, bridgeMm: 4.5 });
    expect(wide.stats.cutLengthMm).toBeLessThan(drawing.stats.cutLengthMm);
    const small = await vectorizeImage(photo, { ...base, widthMm: 50 });
    expect(small.heightMm).toBeCloseTo(62.5, 0);
    expect(small.stats.cutLengthMm).toBeLessThan(drawing.stats.cutLengthMm * 0.7);
  });

  it('the detail slider changes the amount of geometry, the smoothing slider the roughness', async () => {
    const coarse = await vectorizeImage(photo, { ...base, detail: 1 });
    const fine = await vectorizeImage(photo, { ...base, detail: 10 });
    expect(fine.stats.points).toBeGreaterThan(coarse.stats.points);
    const rough = await vectorizeImage(photo, { ...base, smoothing: 0 });
    const smooth = await vectorizeImage(photo, { ...base, smoothing: 10 });
    expect(smooth.stats.points).toBeLessThan(rough.stats.points);
  });
});

describe('leather / acrylic preset', () => {
  it('engraves the details on LAYER_ENGRAVE and cuts one outer contour on LAYER_CUT', async () => {
    const drawing = await vectorizeImage(photo, { ...base, preset: 'LEATHER_ACRYLIC', cutShape: 'RECT' });
    const layers = drawing.paths.reduce<Record<string, number>>((acc, p) => ({ ...acc, [p.layer]: (acc[p.layer] ?? 0) + 1 }), {});
    expect(layers[LAYER_CUT]).toBe(1);
    expect(layers[LAYER_ENGRAVE]).toBeGreaterThanOrEqual(4); // ring outer + inner, two eyes, mouth
    expect(drawing.paths.every((p) => p.closed)).toBe(true);
    const dxf = fileFacts(drawing);
    expect(dxf.entities.filter((e) => e.layer === LAYER_CUT)).toHaveLength(1);
    // The outer contour encloses everything that is engraved.
    const cut = drawing.paths.find((p) => p.layer === LAYER_CUT)!;
    const xs = cut.points.map((p) => p[0]); const ys = cut.points.map((p) => p[1]);
    for (const p of drawing.paths.filter((x) => x.layer === LAYER_ENGRAVE)) for (const [x, y] of p.points) {
      expect(x).toBeGreaterThan(Math.min(...xs)); expect(x).toBeLessThan(Math.max(...xs));
      expect(y).toBeGreaterThan(Math.min(...ys)); expect(y).toBeLessThan(Math.max(...ys));
    }
  });

  it.each(['RECT', 'OVAL', 'SILHOUETTE'] as const)('builds a closed %s cut contour that encloses the engraving', async (cutShape) => {
    const drawing = await vectorizeImage(photo, { ...base, preset: 'LEATHER_ACRYLIC', cutShape });
    const cut = drawing.paths.filter((p) => p.layer === LAYER_CUT);
    expect(cut).toHaveLength(1);
    expect(cut[0].closed).toBe(true);
    expect(cut[0].points.length).toBeGreaterThan(8);
    expect(Math.abs(signedArea(cut[0].points))).toBeGreaterThan(drawing.widthMm * drawing.heightMm * 0.3);
  });
});

describe('files', () => {
  it('the SVG draws the same paths in millimetres; the free preview is watermarked', async () => {
    const drawing = await vectorizeImage(photo, base);
    const clean = toSvg(drawing);
    expect(clean).toContain('mm"');
    expect((clean.match(/<path /g) ?? []).length).toBe(1); // one path element per CAM layer (wood: CUT only)
    expect((clean.match(/M/g) ?? []).length).toBe(drawing.paths.length);
    expect(clean).toContain('viewBox="0 0 100.000');
    expect(clean).toContain('id="CUT"');
    expect(clean).toContain('#FF0000');
    expect(clean).not.toContain('PREVIEW');
    expect(toSvg(drawing, { preview: true, watermark: true })).toContain('PREVIEW');
  });
});

describe('input checks', () => {
  it('refuses something that is not a picture', async () => {
    await expect(vectorizeImage(Buffer.from('not an image at all'), base)).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('refuses a result taller than the machine bed', async () => {
    const tall = await sharp({ create: { width: 100, height: 2000, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(vectorizeImage(tall, { ...base, widthMm: 600 })).rejects.toBeInstanceOf(InvalidImageError);
  });

  it('validates the form fields and ignores nothing silently', () => {
    expect(normalizeParams({})).toMatchObject({ ok: true, value: { preset: 'WOOD_CUT', widthMm: 150, detail: 6, smoothing: 4, bridgeMm: 2.8, cutShape: 'NONE', mirror: false, toleranceMm: 0.05 } });
    expect(normalizeParams({ preset: 'LEATHER_ACRYLIC', widthMm: '80.55', detail: '99', smoothing: '-3', cutShape: 'OVAL', mirror: 'true' })).toMatchObject({ ok: true, value: { preset: 'LEATHER_ACRYLIC', widthMm: 80.6, detail: 10, smoothing: 0, cutShape: 'OVAL', mirror: true } });
    // A field left out takes the chosen preset's default (plasma: wide bridges, coarse dust filter).
    expect(normalizeParams({ preset: 'METAL_PLASMA' })).toMatchObject({ ok: true, value: { bridgeMm: 3, minSpeckleMm2: 4, toleranceMm: 0.15 } });
    expect(normalizeParams({ preset: 'CNC_VCARVE' })).toMatchObject({ ok: true, value: { cutShape: 'RECT', offsetMm: 6 } });
    expect(normalizeParams({ mirror: 'yes' }).ok).toBe(false);
    expect(normalizeParams({ offsetMm: 0 }).ok).toBe(false);
    expect(normalizeParams({ toleranceMm: 2 }).ok).toBe(false);
    expect(normalizeParams({ minSpeckleMm2: -1 }).ok).toBe(false);
    expect(normalizeParams({ preset: 'STEEL' }).ok).toBe(false);
    expect(normalizeParams({ widthMm: 5 }).ok).toBe(false);
    expect(normalizeParams({ widthMm: 5000 }).ok).toBe(false);
    expect(normalizeParams({ bridgeMm: 0.1 }).ok).toBe(false);
    // Through-cut wood and plasma never go below a 2.5 mm bridge; engraving presets keep the thin value.
    expect(normalizeParams({ preset: 'WOOD_CUT', bridgeMm: '1' })).toMatchObject({ ok: true, value: { bridgeMm: 2.5 } });
    expect(normalizeParams({ preset: 'WOOD_CUT', bridgeMm: '3.4' })).toMatchObject({ ok: true, value: { bridgeMm: 3.4 } });
    expect(normalizeParams({ preset: 'LEATHER_ACRYLIC', bridgeMm: '1' })).toMatchObject({ ok: true, value: { bridgeMm: 1 } });
    expect(normalizeParams({ widthMm: 'abc' }).ok).toBe(false);
    expect(normalizeParams({ cutShape: 'STAR' }).ok).toBe(false);
  });
});

describe('geometry and tracing building blocks', () => {
  it('traces a ring as one outer loop with one hole, and a diagonal touch as two separate shapes', () => {
    const w = 12; const h = 12;
    const ring = new Uint8Array(w * h);
    for (let y = 2; y < 10; y += 1) for (let x = 2; x < 10; x += 1) ring[y * w + x] = 1;
    for (let y = 4; y < 8; y += 1) for (let x = 4; x < 8; x += 1) ring[y * w + x] = 0;
    const groups = groupLoops(traceLoops({ width: w, height: h, data: ring }));
    expect(groups).toHaveLength(1);
    expect(groups[0].holes).toHaveLength(1);
    expect(groups[0].outer.area).toBe(64);
    expect(groups[0].holes[0].area).toBe(-16);

    const diag = new Uint8Array(w * h);
    diag[3 * w + 3] = 1; diag[4 * w + 4] = 1;
    expect(traceLoops({ width: w, height: h, data: diag }).filter((l) => l.area > 0)).toHaveLength(2);
  });

  it('drops specks and tiny holes', () => {
    const w = 20; const h = 20;
    const data = new Uint8Array(w * h);
    for (let y = 5; y < 15; y += 1) for (let x = 5; x < 15; x += 1) data[y * w + x] = 1;
    data[9 * w + 9] = 0; // a one-pixel hole
    data[1 * w + 1] = 1; // a one-pixel speck
    const cleaned: Mask = cleanMask({ width: w, height: h, data }, 4, 4);
    expect(cleaned.data[9 * w + 9]).toBe(1);
    expect(cleaned.data[1 * w + 1]).toBe(0);
  });

  it('carves gaps of the asked width out of a closed loop and keeps the rest', () => {
    const square = [[0, 0], [20, 0], [20, 20], [0, 20]] as Array<[number, number]>;
    const pieces = carveGaps(square, [10, 50], 2);
    expect(pieces).toHaveLength(2);
    const kept = pieces.reduce((n, p) => n + p.slice(1).reduce((sum, pt, i) => sum + Math.hypot(pt[0] - p[i][0], pt[1] - p[i][1]), 0), 0);
    expect(kept).toBeGreaterThan(perimeter(square) - 4.6);
    expect(kept).toBeLessThan(perimeter(square) - 3.2);
    expect(carveGaps(square, [], 2)).toEqual([]);
  });

  it('simplifies a dense loop without changing its shape much', () => {
    const circle = Array.from({ length: 400 }, (_, i) => [50 + 40 * Math.cos((i / 400) * 2 * Math.PI), 50 + 40 * Math.sin((i / 400) * 2 * Math.PI)] as [number, number]);
    const simple = simplifyClosed(resampleClosed(circle, 0.5), 0.2);
    expect(simple.length).toBeLessThan(120);
    expect(Math.abs(signedArea(simple))).toBeGreaterThan(Math.PI * 40 * 40 * 0.98);
  });
});

describe('JPG export', () => {
  test('a high-resolution JPEG on white paper with dark contours, aspect ratio kept', async () => {
    const drawing = await vectorizeImage(photo, base);
    const jpg = await toJpg(drawing);
    const meta = await sharp(jpg).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width!).toBeGreaterThanOrEqual(JPG_MIN_WIDTH_PX);
    // Same proportions as the drawing plus an even margin (6% of the long side on every edge).
    const pad = Math.max(drawing.widthMm, drawing.heightMm) * 0.06;
    expect(meta.height! / meta.width!).toBeCloseTo((drawing.heightMm + 2 * pad) / (drawing.widthMm + 2 * pad), 2);

    const { data, info } = await sharp(jpg).raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => { const i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
    for (const [x, y] of [[0, 0], [info.width - 1, 0], [0, info.height - 1], [info.width - 1, info.height - 1]]) {
      for (const c of px(x, y)) expect(c).toBeGreaterThanOrEqual(250); // white background in every corner
    }
    let dark = 0;
    for (let i = 0; i < data.length; i += info.channels) if (data[i] < 80 && data[i + 1] < 80 && data[i + 2] < 80) dark += 1;
    expect(dark).toBeGreaterThan(1000); // the contours are really drawn, in a dark colour
  });

  test('jpgSize keeps the minimum width for tall and wide drawings, and bounds a strip-like one', () => {
    expect(jpgSize(100, 100).width).toBeGreaterThanOrEqual(JPG_MIN_WIDTH_PX);
    const tall = jpgSize(10, 45); // 4.5:1 still gets the full minimum width
    expect(tall.width).toBeGreaterThanOrEqual(JPG_MIN_WIDTH_PX);
    expect(tall.height / tall.width).toBeCloseTo(4.5, 1);
    expect(jpgSize(1000, 10).width).toBeGreaterThanOrEqual(JPG_MIN_WIDTH_PX);
    const strip = jpgSize(20, 186); // the tallest allowed drawing (20 x 900 mm + margin): height capped, ratio kept
    expect(strip.height).toBeLessThanOrEqual(12000);
    expect(strip.height / strip.width).toBeCloseTo(186 / 20, 1);
  });
});
