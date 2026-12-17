/**
 * The look of one AI lesson-video slide, as SVG (rasterised by lessonVideoRender.ts). 1920x1080 with a bottom
 * safe area the video player's controls can cover without hiding text or pictures. A photo layout leaves a
 * transparent window (`photoBox`) that the renderer fills with the moving picture underneath. Text is wrapped and,
 * for headings, shrunk by its drawn width (slideTextFit.ts), so long Georgian titles stay inside the frame.
 */
import type { VisualLayout } from './lessonStoryboard';
import { fitText, textWidth, wrapToWidth } from './slideTextFit';

export const SLIDE_WIDTH = 1920;
export const SLIDE_HEIGHT = 1080;
export const SAFE_BOTTOM = 110;

const FONT = 'Noto Sans Georgian, Noto Sans, Sylfaen, Segoe UI, Arial, sans-serif';
const LEFT = 130;
const RIGHT = SLIDE_WIDTH - 130;
const FOOTER_Y = SLIDE_HEIGHT - SAFE_BOTTOM - 18;
const CONTENT_BOTTOM = FOOTER_Y - 62;
const SPLIT = { 'split-image-right': { box: 1070, column: [LEFT, 1020] }, 'split-image-left': { box: LEFT, column: [900, RIGHT] } } as const;

export interface PhotoBox { x: number; y: number; width: number; height: number }

export interface SlideView {
  badge: string;
  heading: string;
  bullets: string[];
  accent: string;
  footer: string;
  counter: string;
  visualLayout?: VisualLayout;
  stat?: { value: string; label: string };
  example?: string[];
}

export function photoBox(layout: VisualLayout | undefined): PhotoBox | null {
  if (layout === 'full-bleed-photo-overlay') return { x: 0, y: 0, width: SLIDE_WIDTH, height: SLIDE_HEIGHT };
  if (layout !== 'split-image-right' && layout !== 'split-image-left') return null;
  return { x: SPLIT[layout].box, y: 196, width: 720, height: CONTENT_BOTTOM - 196 };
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

// Text inside a card starts after the check mark (86 px) and keeps 38 px clear of the card's right edge.
const CARD_TEXT_INSET = 124;
const lineFits = (value: string, width: number, font: number, bold = false) => wrapToWidth(value, width, font, 1, bold).lines[0] ?? '';

// Tried from the most generous to the tightest until every bullet card fits above the footer.
const SIZES = [
  { font: 34, line: 52, pad: 26, gap: 20, maxLines: 3 },
  { font: 30, line: 46, pad: 20, gap: 14, maxLines: 3 },
  { font: 27, line: 40, pad: 14, gap: 12, maxLines: 2 },
];

function layoutCards(bullets: string[], width: number, available: number) {
  let result = { size: SIZES[0], cards: [] as { lines: string[]; height: number }[] };
  for (const size of SIZES) {
    const cards = bullets.map((b) => {
      const { lines } = wrapToWidth(b, width - CARD_TEXT_INSET, size.font, size.maxLines);
      return { lines, height: lines.length * size.line + size.pad * 2 };
    });
    result = { size, cards };
    if (cards.reduce((sum, c) => sum + c.height + size.gap, -size.gap) <= available) return result;
  }
  // Still too tall: drop the last cards (the narration covers them).
  let used = -result.size.gap;
  return { size: result.size, cards: result.cards.filter((c) => (used += c.height + result.size.gap) <= available) };
}

const text = (x: number, y: number, size: number, fill: string, value: string, extra = '') =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}"${extra}>${escapeXml(value)}</text>`;

function bulletCards(bullets: string[], x: number, width: number, top: number, accent: string): string {
  const { size, cards } = layoutCards(bullets.filter(Boolean), width, CONTENT_BOTTOM - top);
  let y = top;
  return cards
    .map((card) => {
      const cardTop = y;
      y += card.height + size.gap;
      const middle = cardTop + size.pad + size.line / 2;
      return [
        `<rect x="${x}" y="${cardTop}" width="${width}" height="${card.height}" rx="20" fill="#0B1228" fill-opacity="0.55" stroke="#FFFFFF" stroke-opacity="0.11" stroke-width="1.5"/>`,
        `<circle cx="${x + 46}" cy="${middle}" r="17" fill="${accent}" fill-opacity="0.18"/>`,
        `<path d="M ${x + 42} ${middle - 8} l 9 8 l -9 8" fill="none" stroke="${accent}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>`,
        ...card.lines.map((line, i) => text(x + 86, middle + size.font * 0.36 + i * size.line, size.font, '#E8EEF8', line)),
      ].join('\n');
    })
    .join('\n');
}

/** A drawn stand-in when there is no photo: connected nodes around a glowing core. */
function diagram(box: PhotoBox, accent: string): string {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = Math.min(box.width, box.height) / 2.9;
  const nodes = [0, 1, 2, 3, 4, 5].map((i) => ({ x: cx + r * Math.cos((i * Math.PI) / 3), y: cy + r * Math.sin((i * Math.PI) / 3) }));
  return [
    `<circle cx="${cx}" cy="${cy}" r="${r * 1.35}" fill="${accent}" fill-opacity="0.05"/>`,
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${accent}" stroke-opacity="0.28" stroke-width="2" stroke-dasharray="6 12"/>`,
    ...nodes.map((n) => `<line x1="${cx}" y1="${cy}" x2="${n.x}" y2="${n.y}" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="2"/>`),
    ...nodes.map((n, i) => `<circle cx="${n.x}" cy="${n.y}" r="${i % 2 ? 22 : 32}" fill="#16213F" stroke="${accent}" stroke-width="3"/>`),
    `<circle cx="${cx}" cy="${cy}" r="${r * 0.34}" fill="${accent}" fill-opacity="0.22" stroke="${accent}" stroke-width="3"/>`,
    `<path d="M ${cx - 20} ${cy - 28} L ${cx + 28} ${cy} L ${cx - 20} ${cy + 28} Z" fill="${accent}"/>`,
  ].join('\n');
}

function statBlock(stat: { value: string; label: string }, accent: string, top: number): string {
  const cx = 480;
  const cy = (top + CONTENT_BOTTOM) / 2;
  const r = Math.min(250, (CONTENT_BOTTOM - top) / 2 - 10);
  const size = Math.min(150, Math.floor((r * 2.6) / Math.max(3, stat.value.length)));
  return [
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#0B1228" fill-opacity="0.5" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="22"/>`,
    `<path d="M ${cx} ${cy - r} A ${r} ${r} 0 1 1 ${cx - r} ${cy}" fill="none" stroke="${accent}" stroke-width="22" stroke-linecap="round"/>`,
    text(cx, cy + size * 0.2, size, '#F8FAFC', stat.value, ' text-anchor="middle" font-weight="700"'),
    ...wrapToWidth(stat.label, r * 1.5, 26, 2).lines.map((line, i) => text(cx, cy + size * 0.2 + 56 + i * 38, 26, accent, line, ' text-anchor="middle"')),
  ].join('\n');
}

/** The words to say or write, set like quotations so they stand apart from the teaching points. */
function exampleBlock(lines: string[], accent: string, top: number): string {
  const width = RIGHT - LEFT;
  const label = text(LEFT, top + 4, 24, accent, 'EXAMPLE', ' font-weight="700" letter-spacing="4"');
  let y = top + 32;
  const room = CONTENT_BOTTOM - y;
  const size = [38, 33, 28].find((font) => lines.reduce((sum, l) => sum + wrapToWidth(l, width - 120, font, 4).lines.length * font * 1.5 + 60, 0) <= room) ?? 28;
  const cards = lines.map((line) => {
    const wrapped = wrapToWidth(line, width - 120, size, 4).lines;
    return { wrapped, height: Math.round(wrapped.length * size * 1.5) + 40 };
  });
  const body: string[] = [];
  for (const card of cards) {
    if (y + card.height > CONTENT_BOTTOM) break;
    body.push(
      `<rect x="${LEFT}" y="${y}" width="${width}" height="${card.height}" rx="20" fill="#0B1228" fill-opacity="0.7" stroke="#FFFFFF" stroke-opacity="0.11" stroke-width="1.5"/>`,
      `<rect x="${LEFT + 28}" y="${y + 22}" width="7" height="${card.height - 44}" rx="3.5" fill="${accent}"/>`,
      ...card.wrapped.map((l, i) => text(LEFT + 64, y + 20 + size * 1.1 + i * size * 1.5, size, '#F8FAFC', l)),
    );
    y += card.height + 20;
  }
  return [label, ...body].join('\n');
}

export function buildSlideSvg(slide: SlideView, options: { hasPhoto?: boolean } = {}): string {
  const { accent } = slide;
  const layout = slide.visualLayout ?? 'clean-bullets';
  const split = layout === 'split-image-right' || layout === 'split-image-left' ? SPLIT[layout] : null;
  const fullBleed = layout === 'full-bleed-photo-overlay';
  const stat = layout === 'stat-callout' ? slide.stat : undefined;
  const box = photoBox(layout);
  const [left, right] = split ? split.column : [LEFT, fullBleed ? 1260 : RIGHT];
  const width = right - left;

  // The badge pill never runs into the slide counter on the right.
  const counterWidth = textWidth(slide.counter, 23, true);
  const badgeRoom = Math.min(width, RIGHT - counterWidth - 40 - left);
  const badge = lineFits(slide.badge, badgeRoom - 78, 24, true);
  const badgeWidth = Math.min(badgeRoom, Math.ceil(78 + textWidth(badge, 24, true)));
  // A long heading first gets smaller on two lines, then takes a third line, and only then is cut.
  const { size: headingSize, lines: headingLines } = fitText(
    slide.heading,
    width,
    fullBleed
      ? [{ size: 68, maxLines: 2 }, { size: 60, maxLines: 2 }, { size: 54, maxLines: 3 }, { size: 48, maxLines: 3 }]
      : [{ size: 56, maxLines: 2 }, { size: 50, maxLines: 2 }, { size: 46, maxLines: 3 }, { size: 40, maxLines: 3 }],
    true,
  );
  const lineHeight = Math.round(headingSize * 1.32);
  let y = fullBleed ? 300 : 270;
  const heading = headingLines.map((line, i) => text(left, y + i * lineHeight, headingSize, '#F8FAFC', line, ' font-weight="700"')).join('\n');
  y += (headingLines.length - 1) * lineHeight + 34;
  const underline = `<rect x="${left}" y="${y}" width="88" height="6" rx="3" fill="${accent}"/>`;
  y += 52;

  // The stat sits on the left, its supporting points on the right.
  const body = layout === 'example-callout' && slide.example?.length
    ? exampleBlock(slide.example, accent, y)
    : stat
    ? `${statBlock(stat, accent, y - 20)}\n${bulletCards(slide.bullets.slice(0, 3), 850, RIGHT - 850, y, accent)}`
    : bulletCards(slide.bullets, left, width, y, accent);

  // With a photo, the background is cut open (split) or replaced by a dark veil (full bleed).
  const windowed = !!box && !!options.hasPhoto;
  const hole = windowed && split ? `<mask id="hole"><rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="#fff"/><rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="28" fill="#000"/></mask>` : '';
  const background =
    windowed && fullBleed
      ? `<rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="url(#veil)"/>\n<rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="url(#floor)"/>`
      : `<g${hole ? ' mask="url(#hole)"' : ''}>
<rect width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" fill="url(#bg)"/>
<circle cx="1700" cy="80" r="720" fill="url(#glow)"/>
<circle cx="120" cy="1040" r="620" fill="url(#violet)"/>
</g>`;
  const frame = !box
    ? ''
    : windowed
      ? split ? `<rect x="${box.x}" y="${box.y}" width="${box.width}" height="${box.height}" rx="28" fill="none" stroke="${accent}" stroke-opacity="0.5" stroke-width="2"/>` : ''
      : diagram(fullBleed ? { x: 1240, y: 220, width: 600, height: 620 } : box, accent);

  return `<svg width="${SLIDE_WIDTH}" height="${SLIDE_HEIGHT}" viewBox="0 0 ${SLIDE_WIDTH} ${SLIDE_HEIGHT}" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="#0A0F24"/>
    <stop offset="55%" stop-color="#111A36"/>
    <stop offset="100%" stop-color="#0F172A"/>
  </linearGradient>
  <linearGradient id="veil" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0%" stop-color="#070B1C" stop-opacity="0.94"/>
    <stop offset="55%" stop-color="#070B1C" stop-opacity="0.78"/>
    <stop offset="100%" stop-color="#070B1C" stop-opacity="0.28"/>
  </linearGradient>
  <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
    <stop offset="60%" stop-color="#070B1C" stop-opacity="0"/>
    <stop offset="100%" stop-color="#070B1C" stop-opacity="0.85"/>
  </linearGradient>
  <radialGradient id="glow">
    <stop offset="0%" stop-color="${accent}" stop-opacity="0.24"/>
    <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
  </radialGradient>
  <radialGradient id="violet">
    <stop offset="0%" stop-color="#7C3AED" stop-opacity="0.16"/>
    <stop offset="100%" stop-color="#7C3AED" stop-opacity="0"/>
  </radialGradient>
  ${hole}
</defs>
${background}
${frame}
<rect x="${left}" y="96" width="${badgeWidth}" height="56" rx="28" fill="#0B1228" fill-opacity="0.6" stroke="${accent}" stroke-opacity="0.55" stroke-width="1.5"/>
<circle cx="${left + 32}" cy="124" r="6" fill="${accent}"/>
${text(left + 52, 133, 24, accent, badge, ' font-weight="700"')}
${text(RIGHT, 133, 23, '#C3CEE0', slide.counter, ' text-anchor="end" font-weight="600"')}
${heading}
${underline}
${body}
<rect x="${LEFT}" y="${FOOTER_Y - 40}" width="${RIGHT - LEFT}" height="1" fill="#FFFFFF" fill-opacity="0.1"/>
${text(LEFT, FOOTER_Y, 22, '#93A1BA', lineFits(slide.footer, RIGHT - LEFT, 22))}
</svg>`;
}
