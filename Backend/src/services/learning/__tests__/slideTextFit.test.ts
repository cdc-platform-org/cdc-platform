// Long Georgian lesson titles and points stay inside the slide: text is wrapped and headings shrink by drawn width.
import fs from 'fs';
import path from 'path';
import { LAYOUTS } from '../lessonStoryboard';
import { W, frameSvg } from '../../videoTutorials/slideSvg';
import { SLIDE_WIDTH, buildSlideSvg } from '../lessonSlideSvg';
import { fitText, textWidth, wrapToWidth } from '../slideTextFit';

const TITLE = 'HTML5 დოკუმენტის ჩონჩხი და ძირითადი სემანტიკური ტეგები';
const LONG_POINT = 'სემანტიკური ტეგები (header, nav, main, article, section, footer) ბრაუზერსა და ეკრანის წამკითხველს გვერდის სტრუქტურას უხსნის';

// Every <text> drawn from the left edge: where it starts, its size, weight and words.
const texts = (svg: string) =>
  Array.from(svg.matchAll(/<text x="([\d.]+)" y="[\d.]+" font-family="[^"]*" font-size="([\d.]+)" fill="[^"]*"([^>]*)>([^<]*)<\/text>/g))
    .filter((m) => !m[3].includes('text-anchor'))
    .map((m) => ({ x: Number(m[1]), size: Number(m[2]), bold: m[3].includes('font-weight="700"'), value: m[4].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'") }));

describe('wrapToWidth / fitText', () => {
  it('no line is wider than the box, and Georgian wraps sooner than Latin of the same length', () => {
    for (const line of wrapToWidth(TITLE, 890, 56, 3, true).lines) expect(textWidth(line, 56, true)).toBeLessThanOrEqual(890);
    expect(textWidth('ა'.repeat(20), 40)).toBeGreaterThan(textWidth('a'.repeat(20), 40));
  });

  it('cuts with an ellipsis only when the text needs more lines, and splits a word wider than the line', () => {
    expect(wrapToWidth('short', 500, 30, 1)).toEqual({ lines: ['short'], truncated: false });
    const cut = wrapToWidth(LONG_POINT.repeat(4), 600, 30, 2);
    expect(cut.truncated).toBe(true);
    expect(cut.lines).toHaveLength(2);
    expect(cut.lines[1].endsWith('…')).toBe(true);
    expect(textWidth(cut.lines[1], 30)).toBeLessThanOrEqual(600);
    const split = wrapToWidth('ა'.repeat(80), 400, 30, 5);
    expect(split.lines.length).toBeGreaterThan(1);
    for (const line of split.lines) expect(textWidth(line, 30)).toBeLessThanOrEqual(400);
  });

  it('takes the largest size that fits whole, and the last size cut when nothing fits', () => {
    expect(fitText('HTML5', 890, [{ size: 56, maxLines: 2 }, { size: 40, maxLines: 3 }], true).size).toBe(56);
    const long = fitText(TITLE.repeat(3), 890, [{ size: 56, maxLines: 2 }, { size: 40, maxLines: 3 }], true);
    expect(long.size).toBe(40);
    expect(long.lines).toHaveLength(3);
  });
});

describe('buildSlideSvg keeps long Georgian text inside the frame', () => {
  it.each([...LAYOUTS, 'example-callout' as const])('%s', (visualLayout) => {
    const view = {
      badge: 'მოდული 1 · HTML5 საფუძვლები და დოკუმენტის სტრუქტურა', heading: TITLE, bullets: [LONG_POINT, LONG_POINT, 'DOCTYPE, html, head, body'],
      accent: '#38BDF8', footer: 'ვებ-პროგრამირება: HTML5, CSS3 და JavaScript ნულიდან — სრული კურსი დამწყებთათვის და არა მხოლოდ', counter: 'CDC Academy • 1 / 6',
      visualLayout, stat: { value: '5', label: 'სემანტიკური ტეგი, რომელიც ყველა გვერდს სჭირდება' }, example: ['<!DOCTYPE html> <html lang="ka"> <head> <meta charset="utf-8"> <title>ჩემი პირველი გვერდი</title> </head>'],
    };
    for (const hasPhoto of [true, false]) {
      const svg = buildSlideSvg(view, { hasPhoto });
      const drawn = texts(svg);
      expect(drawn.length).toBeGreaterThan(3);
      // Nothing passes the frame's 130 px margin, and the text column stays clear of the photo window; the footer spans the slide.
      const columnEnd = ({ 'split-image-right': 1020, 'full-bleed-photo-overlay': 1260 } as Record<string, number>)[visualLayout] ?? SLIDE_WIDTH - 130;
      for (const t of drawn) {
        const end = t.x + textWidth(t.value, t.size, t.bold);
        expect(end).toBeLessThanOrEqual(t.size === 22 ? SLIDE_WIDTH - 130 : columnEnd);
      }
      const heading = drawn.filter((t) => t.bold && t.size >= 40);
      expect(heading.length).toBeGreaterThan(0);
      expect(heading.map((t) => t.value).join(' ')).toBe(TITLE); // the whole title, not cut
    }
  });
});

describe('tutorial frames (interactive video lessons) keep long Georgian text inside the frame and the caption box', () => {
  // Every <text>: where it is anchored, its size, weight and words.
  const drawn = (svg: string) =>
    Array.from(svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-family="[^"]*" font-size="([\d.]+)" fill="[^"]*"([^>]*)>([^<]*)<\/text>/g)).map((m) => ({
      x: Number(m[1]), y: Number(m[2]), size: Number(m[3]), bold: m[4].includes('font-weight="700"'), anchor: /text-anchor="(\w+)"/.exec(m[4])?.[1] ?? 'start', spaced: m[4].includes('letter-spacing'),
      value: m[5].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'"),
    }));
  const CAPTION = 'ახლა გახსენი index.html ფაილი, ჩაწერე დოკუმენტის ჩონჩხი და დაამატე სემანტიკური ტეგები — header, nav, main და footer — შემდეგ კი ფაილი ბრაუზერში გახსენი და შედეგი შეამოწმე, რომ გვერდის სტრუქტურა სწორად ჩანდეს ყველა მოწყობილობაზე';

  it.each(['title', 'bullets', 'steps', 'callout'] as const)('%s', (kind) => {
    const slide = { kind, title: kind === 'title' ? 'პროგრამირების საფუძვლები და ვებ-დეველოპმენტი' : TITLE, bullets: [LONG_POINT, LONG_POINT, 'DOCTYPE — html — head — body'], narration: 'x' };
    const svg = frameSvg({ slide, caption: CAPTION, captionIndex: 2, captionCount: 3, slideIndex: 0, slideCount: 3, language: 'ka' });
    const texts = drawn(svg).filter((t) => !t.spaced); // the short upper-case label uses letter spacing
    for (const t of texts) {
      const width = textWidth(t.value, t.size, t.bold);
      if (t.anchor === 'middle') {
        // The caption, centred in its 1560 px box with 40 px padding.
        expect(width / 2).toBeLessThanOrEqual(1560 / 2 - 40);
      } else if (t.anchor === 'start') {
        expect(t.x + width).toBeLessThanOrEqual(W - 120);
      }
    }
    const caption = texts.filter((t) => t.anchor === 'middle' && !t.bold).map((t) => t.value).join(' '); // step numbers are bold
    expect(caption).toBe(CAPTION); // the whole spoken line, not cut
    // Vertically: list lines never overlap each other and stay above the caption box.
    const boxTop = Number(/<rect x="180" y="([\d.]+)" width="1560"/.exec(svg)?.[1]);
    const list = texts.filter((t) => t.anchor === 'start' && !t.bold && t.x >= 180 && t.size <= 46).map((t) => t);
    for (const t of list) expect(t.y).toBeLessThan(boxTop);
    for (let i = 1; i < list.length; i++) expect(list[i].y - list[i - 1].y).toBeGreaterThanOrEqual(list[i].size);
  });
});

// The width table is only as good as its match with the real font: where Noto Sans Georgian is installed (the container, a dev
// machine), its Georgian letters must not be wider on average than the table assumes. Skipped where the font is absent.
const FONT_DIRS = ['/usr/share/fonts/truetype/noto', 'C:/Windows/Fonts', path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft/Windows/Fonts')];
const fontFile = (name: string) => FONT_DIRS.map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
const bold = fontFile('NotoSansGeorgian-Bold.ttf');
const regular = fontFile('NotoSansGeorgian-Regular.ttf');
(bold && regular ? it : it.skip)('the width table is not narrower than the real Noto Sans Georgian letters', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const opentype = require('opentype.js') as { loadSync: (f: string) => { unitsPerEm: number; charToGlyph: (c: string) => { advanceWidth: number } } };
  const sample = 'ა ბ გ დ ე ვ ზ თ ი კ ლ მ ნ ო პ ჟ რ ს ტ უ ფ ქ ღ ყ შ ჩ ც ძ წ ჭ ხ ჯ ჰ HTML5 <body> — დოკუმენტი'.replace(/ /g, '');
  for (const [file, isBold] of [[bold!, true], [regular!, false]] as const) {
    const font = opentype.loadSync(file);
    const real = Array.from(sample).reduce((sum, ch) => sum + font.charToGlyph(ch).advanceWidth / font.unitsPerEm, 0) * 100;
    expect(textWidth(sample, 100, isBold)).toBeGreaterThanOrEqual(real);
  }
});
