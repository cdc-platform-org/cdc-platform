// Step illustrations: every step the engine writes gets a diagram, diagrams stay inside their frame, and the glyphs the
// PDF font lacks (arrows, "parallel") never appear in any text; Georgian tailoring terms replace the literal translations.
import { STEP, STEP_ORDER } from '../guideText';
import { DIAGRAM_H, DIAGRAM_W, stepDiagram, stepKeyFor } from '../stepDiagrams';
import { buildSizeChart } from '../sizeChart';
import type { GarmentType, PatternSpec } from '../types';

const spec = (garment: GarmentType): PatternSpec => ({ garment, range: 'adult-xs-3xl', sizes: ['S', 'M', 'L'], brand: 'B', title: 'T', styleNotes: '', seamAllowanceMm: 10, hemAllowanceMm: 20 });
const TOFU = /[→↔☐²∥]/;

describe('step diagrams', () => {
  for (const g of Object.keys(STEP_ORDER) as GarmentType[]) {
    it(`${g}: every step has a non-empty diagram inside the frame`, () => {
      for (const key of STEP_ORDER[g]) {
        expect(stepKeyFor(STEP[key])).toBe(key);
        const prims = stepDiagram(key, spec(g));
        expect(prims.length).toBeGreaterThan(0);
        for (const p of prims) {
          if (p.t === 'text') expect(p.text).not.toMatch(TOFU);
          if (p.t === 'poly') for (const q of p.pts) {
            expect(q.x).toBeGreaterThanOrEqual(-1);
            expect(q.x).toBeLessThanOrEqual(DIAGRAM_W + 1);
            expect(q.y).toBeGreaterThanOrEqual(-1);
            expect(q.y).toBeLessThanOrEqual(DIAGRAM_H + 1);
          }
        }
      }
    });
  }

  it('an admin-rewritten step has no diagram', () => {
    expect(stepKeyFor({ en: 'My own step' })).toBeNull();
  });

  it('uses proper Georgian tailoring terms in the trousers size chart', () => {
    const cols = buildSizeChart(spec('trousers')).columns.map((c) => c.ka).join('|');
    expect(cols).toContain('უბის სიღრმე');
    expect(cols).toContain('შიდა ნაკერის სიგრძე');
    expect(cols).toContain('გარე ნაკერის სიგრძე');
    expect(cols).not.toContain('ჯდომა');
  });
});
