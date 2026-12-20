// Run: node --test src/utils/__tests__/cncDxfWriter.test.ts (from Frontend/; Node >= 22.18 strips TS types).
// The browser port of the server's DXF / SVG writers (../cncDxfWriter.ts) gives the same text as the server for the
// drawings in Backend/src/services/cncDxf/__tests__/fixtures/dxfGolden.json (the Backend test dxfGolden.test.ts checks
// the server against the same file), plus the edited-drawing path end to end: model -> delete -> DXF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { jpgSize, jpgSvg, toDxf, toLayerGeometry, toSvgFile } from '../cncDxfWriter.ts';
// @ts-expect-error TS5097: as above.
import { buildContourModel, editDelete, EMPTY_EDITS, exportDrawing } from '../cncContours.ts';
import type { ExportDrawing } from '../cncContours';

interface GoldenCase { name: string; drawing: ExportDrawing; r2000: string; r12: string; svg: string; layerGeometry: Record<string, unknown> }
const golden = JSON.parse(readFileSync(join(process.cwd(), '..', 'Backend', 'src', 'services', 'cncDxf', '__tests__', 'fixtures', 'dxfGolden.json'), 'utf8')) as {
  cases: GoldenCase[];
  jpgSizes: Array<{ viewW: number; viewH: number; width: number; height: number }>;
};

for (const c of golden.cases) {
  test(`same DXF R2000 / R12 / SVG / layer geometry as the server: ${c.name}`, () => {
    assert.equal(toDxf(c.drawing, { version: 'R2000' }), c.r2000);
    assert.equal(toDxf(c.drawing, { version: 'R12' }), c.r12);
    assert.equal(toSvgFile(c.drawing), c.svg);
    assert.deepEqual(toLayerGeometry(c.drawing), c.layerGeometry);
  });
}

test('same JPG pixel sizes as the server, and the JPG picture keeps every layer', () => {
  for (const s of golden.jpgSizes) assert.deepEqual(jpgSize(s.viewW, s.viewH), { width: s.width, height: s.height });
  const pic = jpgSvg(golden.cases[0].drawing);
  assert.equal(pic.width, 3000);
  assert.match(pic.svg, /stroke="#0f172a"/); // CUT
  assert.match(pic.svg, /stroke="#334155"/); // ENGRAVE
  assert.match(pic.svg, /stroke="#0e7490"/); // ENGRAVE_LINE
});

/** Entity layers of a DXF in file order (LWPOLYLINE in R2000, POLYLINE in R12). */
function entityLayers(dxf: string): string[] {
  const rows = dxf.split('\r\n');
  const layers: string[] = [];
  for (let i = 0; i + 3 < rows.length; i += 2) {
    if (rows[i] === '0' && (rows[i + 1] === 'LWPOLYLINE' || rows[i + 1] === 'POLYLINE')) {
      for (let j = i + 2; j + 1 < rows.length; j += 2) if (rows[j] === '8') { layers.push(rows[j + 1]); break; }
    }
  }
  return layers;
}

test('a deleted contour is not in the exported DXF, and the file is re-anchored at (0,0)', () => {
  // A 100 x 80 frame: a silhouette cut, one engraved face shape, and a stray speck far right at the frame's edge.
  const model = buildContourModel({
    widthMm: 100,
    heightMm: 80,
    cut: 'M0.000 0.000L90.000 0.000L90.000 80.000L0.000 80.000Z',
    engrave: 'M10.000 10.000L50.000 10.000L50.000 50.000L10.000 50.000ZM98.000 40.000L100.000 40.000L100.000 42.000L98.000 42.000Z',
    engraveLine: '',
  });
  const edits = editDelete(EMPTY_EDITS, ['ENGRAVE:1']);
  const drawing = exportDrawing(model, edits.deleted);
  assert.equal(drawing.widthMm, 90); // the speck defined the right edge; the silhouette does now
  assert.equal(drawing.heightMm, 80);
  const r2000 = toDxf(drawing, { version: 'R2000' });
  const r12 = toDxf(drawing, { version: 'R12' });
  assert.deepEqual(entityLayers(r2000), ['ENGRAVE', 'CUT']); // engraving first, the cut last
  assert.deepEqual(entityLayers(r12), ['ENGRAVE', 'CUT']);
  assert.doesNotMatch(r2000, /\r\n98\.0000\r\n/); // no vertex of the speck
  assert.match(r2000, /\$EXTMAX\r\n10\r\n90\.0000\r\n20\r\n80\.0000/);
  assert.doesNotMatch(toSvgFile(drawing), /98\.000/);
});
