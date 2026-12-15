// AI video slides: nothing is drawn in the bottom safe area, however long the lesson text is.
import { SAFE_BOTTOM, SLIDE_HEIGHT, buildSlideSvg, wrapLines } from '../lessonSlideSvg';

const view = { badge: 'მოდული', heading: 'სათაური', bullets: ['ერთი'], accent: '#38BDF8', footer: 'კურსი', counter: 'CDC Academy • 1 / 2' };
const textBaselines = (svg: string) => Array.from(svg.matchAll(/<text x="[\d.]+" y="([\d.]+)"/g), (m) => Number(m[1]));
const cardBottoms = (svg: string) => Array.from(svg.matchAll(/y="([\d.]+)" width="1660" height="([\d.]+)" rx="20"/g), (m) => Number(m[1]) + Number(m[2]));

it.each([
  ['short', view],
  ['very long', { ...view, heading: 'ძალიან გრძელი სათაური '.repeat(12), badge: 'ბეჯი '.repeat(30), footer: 'კურსის სახელი '.repeat(30), bullets: Array(7).fill('გრძელი პუნქტი სიტყვებით '.repeat(20)) }],
])('keeps %s content above the safe area', (_name, slide) => {
  const svg = buildSlideSvg(slide);
  const limit = SLIDE_HEIGHT - SAFE_BOTTOM;
  expect(SAFE_BOTTOM).toBeGreaterThanOrEqual(90);
  expect(Math.max(...textBaselines(svg))).toBeLessThanOrEqual(limit);
  expect(Math.max(...cardBottoms(svg))).toBeLessThan(limit - 60);
  expect(cardBottoms(svg).length).toBeGreaterThan(0);
});

it('escapes lesson text and splits a word that cannot wrap', () => {
  expect(buildSlideSvg({ ...view, heading: '<b>&"' })).toContain('&lt;b&gt;&amp;&quot;');
  expect(wrapLines('x'.repeat(25), 10, 3)).toEqual(['x'.repeat(10), 'x'.repeat(10), 'x'.repeat(5)]);
  expect(wrapLines('one two three four', 8, 1)).toEqual(['one two…']);
});
