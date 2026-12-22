/**
 * One 1920x1080 tutorial frame as SVG (turned into a PNG by sharp in render.ts): brand header, the slide (title card, key
 * takeaways, numbered steps or a callout) and the burned-in caption in a box above the player-controls safe area, plus a progress
 * bar. Bullets appear one by one while the slide is spoken. Text is escaped, fonts are the Georgian/Armenian/Cyrillic-capable
 * Noto set that lesson videos already use. Text is wrapped by its drawn width (learning/slideTextFit.ts) and titles and the
 * caption shrink before they are cut, so long Georgian lines never run past the frame or out of the caption box.
 */
import { escapeXml } from '../learning/lessonSlideSvg';
import { fitText, wrapToWidth } from '../learning/slideTextFit';
import type { TutorialLanguage, TutorialSlide } from './plan';

export const W = 1920;
export const H = 1080;
const FONT = 'Noto Sans Georgian, Noto Sans Armenian, Noto Sans, Sylfaen, Segoe UI, Arial, sans-serif';

/** The few fixed words drawn on a slide. */
export const SLIDE_LABELS: Record<TutorialLanguage, { tutorial: string; takeaways: string; step: string; tip: string }> = {
  ka: { tutorial: 'ტუტორიალი', takeaways: 'მთავარი', step: 'ნაბიჯი', tip: 'რჩევა' },
  en: { tutorial: 'Tutorial', takeaways: 'Key takeaways', step: 'Step', tip: 'Tip' },
  de: { tutorial: 'Anleitung', takeaways: 'Das Wichtigste', step: 'Schritt', tip: 'Tipp' },
  es: { tutorial: 'Tutorial', takeaways: 'Lo esencial', step: 'Paso', tip: 'Consejo' },
  fr: { tutorial: 'Tutoriel', takeaways: "L'essentiel", step: 'Étape', tip: 'Astuce' },
  uk: { tutorial: 'Урок', takeaways: 'Головне', step: 'Крок', tip: 'Порада' },
  tr: { tutorial: 'Eğitim', takeaways: 'Öne çıkanlar', step: 'Adım', tip: 'İpucu' },
  hy: { tutorial: 'Ձեռնարկ', takeaways: 'Կարևորը', step: 'Քայլ', tip: 'Խորհուրդ' },
  az: { tutorial: 'Təlimat', takeaways: 'Əsas məqamlar', step: 'Addım', tip: 'Məsləhət' },
};

export interface FrameInput {
  slide: TutorialSlide;
  caption: string;
  /** Which caption of this slide is on screen (0-based) and how many the slide has: drives the bullet reveal. */
  captionIndex: number;
  captionCount: number;
  slideIndex: number;
  slideCount: number;
  language: TutorialLanguage;
  /** False: the caption is not drawn (the player shows it as text and can turn it off); its room stays empty for it. */
  burnCaption?: boolean;
}

const text = (x: number, y: number, size: number, fill: string, value: string, extra = '') =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}"${extra}>${escapeXml(value)}</text>`;

/** How many bullets are visible: all of them by the last caption, at least one from the first. */
export const visibleBullets = (total: number, captionIndex: number, captionCount: number) =>
  total === 0 ? 0 : Math.max(1, Math.min(total, Math.ceil(((captionIndex + 1) / Math.max(1, captionCount)) * total)));

// Left and right margin of the slide text; the caption box is 1560 wide with 40 px padding on each side.
const MARGIN = 120;
const TEXT_WIDTH = W - 2 * MARGIN;
const CAPTION_BOX = 1560;
const CAPTION_WIDTH = CAPTION_BOX - 80;
// Bullets and steps start after their marker at x=220; a callout's text starts at x=180 inside its 1680 px box.
const LIST_WIDTH = W - 220 - MARGIN;
const CALLOUT_WIDTH = MARGIN + TEXT_WIDTH - 180 - 40;

/**
 * Bullets or steps stacked from `top` within `room` px: the largest font at which every item (up to two lines each) fits, then one
 * line each; items that still do not fit are left out (the narration says them). A row is at least the marker's height.
 */
function layoutList(bullets: string[], room: number) {
  let result = { size: 44, lineH: 50, rows: [] as { y: number; lines: string[] }[] };
  for (const { size, maxLines } of [{ size: 44, maxLines: 2 }, { size: 38, maxLines: 2 }, { size: 34, maxLines: 2 }, { size: 34, maxLines: 1 }]) {
    const lineH = Math.round(size * 1.14);
    const heights = bullets.map((b) => {
      const lines = wrapToWidth(b, LIST_WIDTH, size, maxLines).lines;
      return { lines, height: Math.max(64, lines.length * lineH + 18) };
    });
    const total = heights.reduce((sum, h) => sum + h.height, 0);
    // Spare room spreads the rows out a little, as the fixed rows used to (at most 40 px extra each).
    const gap = Math.max(0, Math.min(40, Math.floor((room - total) / Math.max(1, bullets.length))));
    let y = 0;
    const rows = heights.map((h) => {
      const row = { y, lines: h.lines, bottom: y + h.height };
      y += h.height + gap;
      return row;
    });
    result = { size, lineH, rows: rows.filter((r) => r.bottom <= room).map((r) => ({ y: r.y, lines: r.lines })) };
    if (total <= room) break;
  }
  return result;
}

export function frameSvg(f: FrameInput): string {
  const labels = SLIDE_LABELS[f.language];
  // The spoken words are cut only as a last resort: the caption first gets smaller, then takes a fourth line.
  const { size: captionFont, lines: cap } = fitText(f.caption, CAPTION_WIDTH, [{ size: 42, maxLines: 3 }, { size: 38, maxLines: 3 }, { size: 34, maxLines: 4 }]);
  const boxH = cap.length * captionFont * 1.4 + 52;
  const boxY = H - 130 - boxH;
  const { slide } = f;
  const shown = visibleBullets(slide.bullets.length, f.captionIndex, f.captionCount);
  const top = 190;
  let body = '';

  if (slide.kind === 'title') {
    const { size, lines } = fitText(slide.title, TEXT_WIDTH, [{ size: 104, maxLines: 2 }, { size: 92, maxLines: 2 }, { size: 84, maxLines: 3 }, { size: 72, maxLines: 3 }], true);
    const lineH = Math.round(size * 1.15);
    const subtitle = slide.bullets[0] ? fitText(slide.bullets[0], TEXT_WIDTH, [{ size: 46, maxLines: 1 }, { size: 40, maxLines: 1 }, { size: 40, maxLines: 2 }]) : null;
    body = lines.map((l, i) => text(MARGIN, 330 + i * lineH, size, '#F8FAFC', l, ' font-weight="700"')).join('\n')
      + `<rect x="${MARGIN}" y="${330 + lines.length * lineH - 40}" width="160" height="10" rx="5" fill="#22D3EE"/>`
      + (subtitle ? subtitle.lines.map((l, i) => text(MARGIN, 330 + lines.length * lineH + 60 + i * Math.round(subtitle.size * 1.3), subtitle.size, '#CBD5E1', l)).join('\n') : '');
  } else {
    const label = slide.kind === 'steps' ? labels.step : slide.kind === 'callout' ? labels.tip : labels.takeaways;
    const title = fitText(slide.title, TEXT_WIDTH, [{ size: 68, maxLines: 2 }, { size: 60, maxLines: 2 }, { size: 54, maxLines: 2 }], true);
    const titleLineH = Math.round(title.size * 1.15);
    body = text(MARGIN, top + 30, 34, '#22D3EE', label.toUpperCase(), ' font-weight="700" letter-spacing="3"')
      + title.lines.map((l, i) => text(MARGIN, top + 110 + i * titleLineH, title.size, '#F8FAFC', l, ' font-weight="700"')).join('\n');
    const listTop = top + 110 + title.lines.length * titleLineH + 20;
    const room = boxY - 30 - listTop;
    if (slide.kind === 'callout') {
      // The box grows with its text; the text shrinks (then loses lines) until it fits above the caption.
      const items = slide.bullets.slice(0, shown);
      let size = 46;
      let lines: string[] = [];
      for (const font of [46, 40, 36]) {
        size = font;
        lines = items.flatMap((b) => wrapToWidth(b, CALLOUT_WIDTH, font, 2).lines);
        if (lines.length * Math.round(font * 1.39) + 56 <= room) break;
      }
      const lineH = Math.round(size * 1.39);
      const fits = Math.max(1, Math.floor((room - 56) / lineH));
      // A line that does not fit is not just dropped: the last line shown ends with an ellipsis.
      if (lines.length > fits) lines = [...lines.slice(0, fits - 1), wrapToWidth(`${lines[fits - 1]} ${lines[fits]}`, CALLOUT_WIDTH, size, 1).lines[0]];
      const boxHeight = Math.max(120, Math.min(room, lines.length * lineH + 56));
      body += `<rect x="${MARGIN}" y="${listTop}" width="${TEXT_WIDTH}" height="${boxHeight}" rx="28" fill="#FFFFFF" fill-opacity="0.08" stroke="#22D3EE" stroke-opacity="0.5" stroke-width="3"/>`
        + `<rect x="${MARGIN}" y="${listTop}" width="16" height="${boxHeight}" rx="8" fill="#22D3EE"/>`
        + lines.map((l, i) => text(180, listTop + 28 + size + i * lineH, size, '#F1F5F9', l)).join('\n');
    } else {
      // Positions come from ALL bullets, so the list does not jump as they appear one by one.
      const list = layoutList(slide.bullets, room);
      body += list.rows.slice(0, shown).map((row, i) => {
        const cy = listTop + row.y + 28;
        const marker = slide.kind === 'steps'
          ? `<circle cx="160" cy="${cy}" r="30" fill="#7C3AED"/>${text(160, cy + 14, 36, '#FFFFFF', String(i + 1), ' text-anchor="middle" font-weight="700"')}`
          : `<circle cx="160" cy="${cy}" r="14" fill="#22D3EE"/>`;
        return marker + row.lines.map((l, j) => text(220, cy + Math.round(list.size * 0.32) + j * list.lineH, list.size, '#F1F5F9', l)).join('\n');
      }).join('\n');
    }
  }

  const captionBox = f.burnCaption === false ? '' : `<rect x="${(W - CAPTION_BOX) / 2}" y="${boxY}" width="${CAPTION_BOX}" height="${boxH}" rx="30" fill="#020617" fill-opacity="0.74" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="2"/>
${cap.map((l, i) => text(W / 2, boxY + 30 + captionFont * 1.05 + i * captionFont * 1.4, captionFont, '#FFFFFF', l, ' text-anchor="middle"')).join('\n')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A0F24"/><stop offset="0.6" stop-color="#1E1B4B"/><stop offset="1" stop-color="#0E4A5C"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<circle cx="1680" cy="200" r="380" fill="#7C3AED" fill-opacity="0.16"/><circle cx="240" cy="900" r="330" fill="#06B6D4" fill-opacity="0.12"/>
<rect x="96" y="70" width="290" height="62" rx="31" fill="#FFFFFF" fill-opacity="0.12"/>${text(130, 112, 34, '#E2E8F0', 'CDC Academy', ' font-weight="700"')}
${text(W - 96, 112, 32, '#94A3B8', `${labels.tutorial} · ${f.slideIndex + 1}/${f.slideCount}`, ' text-anchor="end"')}
${body}
${captionBox}
<rect x="96" y="${H - 72}" width="${W - 192}" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.15"/>
<rect x="96" y="${H - 72}" width="${Math.round(((W - 192) * (f.slideIndex + (f.captionIndex + 1) / Math.max(1, f.captionCount))) / f.slideCount)}" height="8" rx="4" fill="#22D3EE"/>
</svg>`;
}
