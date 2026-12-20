// Photo to CNC DXF: the server's DXF / SVG writers against fixtures/dxfGolden.json. The browser re-writes a drawing the
// user cleaned up in the Pre-Flight editor with a port of these writers (Frontend src/utils/cncDxfWriter.ts), tested
// against the SAME golden file. If this test fails after a deliberate writer change, regenerate the golden file
// and update the Frontend port with it, so an edited download never differs in format from a server one.
import { readFileSync } from 'fs';
import { join } from 'path';
import { toDxf } from '../dxfWriter';
import { toLayerGeometry, toSvg } from '../svgWriter';
import { jpgSize } from '../jpgWriter';
import type { VectorDrawing } from '../types';

interface GoldenCase {
  name: string;
  drawing: Pick<VectorDrawing, 'widthMm' | 'heightMm' | 'paths'>;
  r2000: string;
  r12: string;
  svg: string;
  layerGeometry: ReturnType<typeof toLayerGeometry>;
}

const golden = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'dxfGolden.json'), 'utf8')) as {
  cases: GoldenCase[];
  jpgSizes: Array<{ viewW: number; viewH: number; width: number; height: number }>;
};

describe('CNC DXF writers match the golden file shared with the browser port', () => {
  it.each(golden.cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    // The writers read only the size and the paths; the rest of a VectorDrawing is filler here.
    const drawing = { ...c.drawing, artworkWidthMm: c.drawing.widthMm, artworkHeightMm: c.drawing.heightMm } as VectorDrawing;
    expect(toDxf(drawing, { version: 'R2000' })).toBe(c.r2000);
    expect(toDxf(drawing, { version: 'R12' })).toBe(c.r12);
    expect(toSvg(drawing)).toBe(c.svg);
    expect(toLayerGeometry(drawing)).toEqual(c.layerGeometry);
  });

  it('keeps the JPG pixel sizes the browser uses for a cleaned drawing', () => {
    for (const s of golden.jpgSizes) expect(jpgSize(s.viewW, s.viewH)).toEqual({ width: s.width, height: s.height });
  });
});
