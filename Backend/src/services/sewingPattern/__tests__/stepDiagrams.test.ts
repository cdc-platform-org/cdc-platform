// Step illustrations: every step the engine writes gets a diagram, diagrams stay inside their frame, and the glyphs the
// PDF font lacks (arrows, "parallel") never appear in any text; Georgian tailoring terms replace the literal translations.
import { STEP, STEP_ORDER } from '../guideText';
import { DIAGRAM_H, DIAGRAM_W, legendPrims, stepDiagram, stepKeyFor } from '../stepDiagrams';
import type { Prim } from '../drawing';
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

  const texts = (prims: Prim[]) => prims.flatMap((p) => (p.t === 'text' ? [p.text] : []));
  const GEORGIAN = /[\u10a0-\u10ff\u1c90-\u1cbf]/;

  it('labels are in one language: English diagrams carry no Georgian, Georgian diagrams no Latin letters', () => {
    for (const g of Object.keys(STEP_ORDER) as GarmentType[]) {
      for (const key of STEP_ORDER[g]) {
        for (const t of texts(stepDiagram(key, spec(g), 'en'))) expect(t).not.toMatch(GEORGIAN);
        for (const t of texts(stepDiagram(key, spec(g), 'ka'))) expect(t).not.toMatch(/[A-Za-z]/);
      }
    }
    expect(texts(legendPrims(0, 0, 'en')).join(' ')).not.toMatch(GEORGIAN);
    expect(texts(legendPrims(0, 0, 'ka')).join(' ')).not.toMatch(/[A-Za-z]/);
  });

  it('joggers steps are drawn on the joggers flat: waistband with elastic + drawstring, ankle cuffs, no sleeve captions', () => {
    const waist = stepDiagram('waistDrawstring', spec('joggers'));
    expect(waist.some((p) => p.t === 'poly' && p.style.stroke === '#16a34a')).toBe(true); // elastic zig-zag
    expect(texts(waist)).toContain('waistband: elastic + drawstring');
    const ankle = texts(stepDiagram('ankleCuffs', spec('joggers'))).join(' ');
    expect(ankle).toContain('ankle cuffs');
    expect(ankle).not.toMatch(/sleeve/i);
    expect(texts(stepDiagram('ankleCuffs', spec('joggers'), 'ka'))).toContain('რიბანის კოჭის მანჟეტები');
  });

  it('tracksuit: top steps use the sweatshirt flat, trouser steps the joggers flat, the last step shows both garments', () => {
    const neck = stepDiagram('neckband', spec('tracksuit'));
    expect(neck.some((p) => p.t === 'poly' && p.style.fill === '#e0e7ff')).toBe(true); // rib band
    expect(texts(stepDiagram('crotch', spec('tracksuit')))).toContain('centre seams and inseams');
    const press = stepDiagram('press', spec('tracksuit'));
    expect(texts(press)).toContain('finished tracksuit set');
    const xs = press.flatMap((p) => (p.t === 'poly' ? p.pts.map((q) => q.x) : []));
    expect(Math.min(...xs)).toBeLessThan(DIAGRAM_W / 2 - 10); // sweatshirt on the left
    expect(Math.max(...xs)).toBeGreaterThan(DIAGRAM_W / 2 + 10); // joggers on the right
  });

  it('woven garments keep the generic diagrams', () => {
    expect(texts(stepDiagram('waistbandElastic', spec('trousers')))).toContain('band folded over the waist edge');
  });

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
