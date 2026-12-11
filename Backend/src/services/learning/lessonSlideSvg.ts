/**
 * The look of one AI lesson-video slide, as SVG (rasterised by lessonVideoRender.ts). 1920x1080 with a bottom
 * safe area the video player's progress bar and controls can cover without hiding any text.
 */
export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;
export const SAFE_BOTTOM = 110;

const FONT = 'Noto Sans Georgian, Noto Sans, Sylfaen, Segoe UI, Arial, sans-serif';
const LEFT = 130;
const RIGHT = SLIDE_WIDTH - 130;
const FOOTER_Y = SLIDE_HEIGHT - SAFE_BOTTOM - 18;
const CONTENT_BOTTOM = FOOTER_Y - 62;

export interface SlideView {
  badge: string;
  heading: string;
  bullets: string[];
  accent: string;
  footer: string;
  counter: string;
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);

/** Word wrap by character count; an unbroken word is split, and cut text ends with an ellipsis. */
export function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .flatMap((w) => w.match(new RegExp(`.{1,${maxChars}}`, 'g')) ?? []);
  const lines: string[] = [];
  for (const word of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && last.length + 1 + word.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = clip(`${kept[maxLines - 1]}…`, maxChars);
  return kept;
}

// Tried from the most generous to the tightest until every bullet card fits above the footer.
// `chars` allows for Georgian letters, which are wider than Latin ones.
const SIZES = [
  { font: 34, line: 52, pad: 26, gap: 20, chars: 68, maxLines: 3 },
  { font: 30, line: 46, pad: 20, gap: 14, chars: 78, maxLines: 3 },
  { font: 27, line: 40, pad: 14, gap: 12, chars: 88, maxLines: 2 },
];

function layoutCards(bullets: string[], available: number) {
  let result = { size: SIZES[0], cards: [] as { lines: string[]; height: number }[] };
  for (const size of SIZES) {
    const cards = bullets.map((b) => {
      const lines = wrapLines(b, size.chars, size.maxLines);
      return { lines, height: lines.length * size.line + size.pad * 2 };
    });
    result = { size, cards };
    if (cards.reduce((sum, c) => sum + c.height + size.gap, -size.gap) <= available) return result;
  }
  // Still too tall: drop the last cards (the narration reads them all).
  let used = -result.size.gap;
  return { size: result.size, cards: result.cards.filter((c) => (used += c.height + result.size.gap) <= available) };
}

const text = (x: number, y: number, size: number, fill: string, value: string, extra = '') =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}"${extra}>${escapeXml(value)}</text>`;

export function buildSlideSvg(slide: SlideView): string {
  const { accent } = slide;
  const badge = clip(slide.badge, 48);
  const badgeWidth = Math.min(1100, 78 + badge.length * 17);

  const headingLines = wrapLines(slide.heading, 40, 2);
  let y = 270;
  const heading = headingLines.map((line, i) => text(LEFT, y + i * 78, 58, '#F8FAFC', line, ' font-weight="700"')).join('\n');
  y += (headingLines.length - 1) * 78 + 34;
  const underline = `<rect x="${LEFT}" y="${y}" width="88" height="6" rx="3" fill="${accent}"/>`;
  y += 52;

  const { size, cards } = layoutCards(slide.bullets.filter(Boolean), CONTENT_BOTTOM - y);
  const body = cards
    .map((card) => {
      const top = y;
      y += card.height + size.gap;
      const middle = top + size.pad + size.line / 2;
      return [
        `<rect x="${LEFT}" y="${top}" width="${RIGHT - LEFT}" height="${card.height}" rx="20" fill="#FFFFFF" fill-opacity="0.045" stroke="#FFFFFF" stroke-opacity="0.09" stroke-width="1.5"/>`,
        `<circle cx="${LEFT + 48}" cy="${middle}" r="17" fill="${accent}" fill-opacity="0.16"/>`,
        `<path d="M ${LEFT + 44} ${middle - 8} l 9 8 l -9 8" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        ...card.lines.map((line, i) => text(LEFT + 90, middle + size.font * 0.36 + i * size.line, size.font, '#E2E8F0', line)),
      ].join('\n');
    })
    .join('\n');

  return `<svg width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#0A0F24"/>
    <stop offset="55%" stop-color="#111A36"/>
    <stop offset="100%" stop-color="#0F172A"/>
  </linearGradient>
  <radialGradient id="glow">
    <stop offset="0%" stop-color="${accent}" stop-opacity="0.24"/>
    <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="violet">
    <stop offset="0%" stop-color="#7C3AED" stop-opacity="0.16"/>
    <stop offset="100%" stop-color="#7C3AED" stop-opacity="0"/>
  </radialGradient>
</defs>
<rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="url(#bg)"/>
<circle cx="1700" cy="80" r="720" fill="url(#glow)"/>
<circle cx="120" cy="1040" r="620" fill="url(#violet)"/>
<rect x="${LEFT}" y="96" width="${badgeWidth}" height="56" rx="28" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.5"/>
<circle cx="${LEFT + 32}" cy="124" r="6" fill="${accent}"/>
${text(LEFT + 52, 133, 24, accent, badge, ' font-weight="700"')}
${text(RIGHT, 133, 23, '#94A3B8', slide.counter, ' text-anchor="end" font-weight="600"')}
${heading}
${underline}
${body}
<rect x="${LEFT}" y="${FOOTER_Y - 40}" width="${RIGHT - LEFT}" height="1" fill="#FFFFFF" fill-opacity="0.08"/>
${text(LEFT, FOOTER_Y, 22, '#7C8AA5', clip(slide.footer, 110))}
</svg>`;
}
