/**
 * One 1920x1080 tutorial frame as SVG (turned into a PNG by sharp in render.ts): brand header, the slide (title card, key
 * takeaways, numbered steps or a callout) and the burned-in caption in a box above the player-controls safe area, plus a progress
 * bar. Bullets appear one by one while the slide is spoken. Text is escaped, fonts are the Georgian/Armenian/Cyrillic-capable
 * Noto set that lesson videos already use.
 */
import { escapeXml, wrapLines } from '../learning/lessonSlideSvg';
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
}

const text = (x: number, y: number, size: number, fill: string, value: string, extra = '') =>
  `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}"${extra}>${escapeXml(value)}</text>`;

/** How many bullets are visible: all of them by the last caption, at least one from the first. */
export const visibleBullets = (total: number, captionIndex: number, captionCount: number) =>
  total === 0 ? 0 : Math.max(1, Math.min(total, Math.ceil(((captionIndex + 1) / Math.max(1, captionCount)) * total)));

export function frameSvg(f: FrameInput): string {
  const labels = SLIDE_LABELS[f.language];
  const captionFont = 42;
  const cap = wrapLines(f.caption, Math.floor((W - 360) / (captionFont * 0.58)), 3);
  const boxH = cap.length * captionFont * 1.4 + 52;
  const boxY = H - 130 - boxH;
  const { slide } = f;
  const shown = visibleBullets(slide.bullets.length, f.captionIndex, f.captionCount);
  const top = 190;
  let body = '';

  if (slide.kind === 'title') {
    const lines = wrapLines(slide.title, 24, 3);
    body = lines.map((l, i) => text(120, 330 + i * 120, 104, '#F8FAFC', l, ' font-weight="700"')).join('\n')
      + `<rect x="120" y="${330 + lines.length * 120 - 40}" width="160" height="10" rx="5" fill="#22D3EE"/>`
      + (slide.bullets[0] ? text(120, 330 + lines.length * 120 + 60, 46, '#CBD5E1', wrapLines(slide.bullets[0], 60, 1)[0]) : '');
  } else {
    const label = slide.kind === 'steps' ? labels.step : slide.kind === 'callout' ? labels.tip : labels.takeaways;
    const titleLines = wrapLines(slide.title, 40, 2);
    body = text(120, top + 30, 34, '#22D3EE', label.toUpperCase(), ' font-weight="700" letter-spacing="3"')
      + titleLines.map((l, i) => text(120, top + 110 + i * 78, 68, '#F8FAFC', l, ' font-weight="700"')).join('\n');
    const listTop = top + 110 + titleLines.length * 78 + 20;
    const room = boxY - 30 - listTop;
    const row = Math.max(64, Math.min(112, Math.floor(room / Math.max(1, slide.bullets.length))));
    const items = slide.bullets.slice(0, shown);
    if (slide.kind === 'callout') {
      const lines = items.flatMap((b) => wrapLines(b, 64, 2));
      body += `<rect x="120" y="${listTop}" width="1680" height="${Math.max(120, Math.min(room, lines.length * 64 + 56))}" rx="28" fill="#FFFFFF" fill-opacity="0.08" stroke="#22D3EE" stroke-opacity="0.5" stroke-width="3"/>`
        + `<rect x="120" y="${listTop}" width="16" height="${Math.max(120, Math.min(room, lines.length * 64 + 56))}" rx="8" fill="#22D3EE"/>`
        + lines.map((l, i) => text(180, listTop + 76 + i * 64, 46, '#F1F5F9', l)).join('\n');
    } else {
      body += items.map((b, i) => {
        const y = listTop + i * row;
        const marker = slide.kind === 'steps'
          ? `<circle cx="160" cy="${y + 28}" r="30" fill="#7C3AED"/>${text(160, y + 42, 36, '#FFFFFF', String(i + 1), ' text-anchor="middle" font-weight="700"')}`
          : `<circle cx="160" cy="${y + 28}" r="14" fill="#22D3EE"/>`;
        const lines = wrapLines(b, 62, 2);
        return marker + lines.map((l, j) => text(220, y + 42 + j * 48, 44, '#F1F5F9', l)).join('\n');
      }).join('\n');
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A0F24"/><stop offset="0.6" stop-color="#1E1B4B"/><stop offset="1" stop-color="#0E4A5C"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<circle cx="1680" cy="200" r="380" fill="#7C3AED" fill-opacity="0.16"/><circle cx="240" cy="900" r="330" fill="#06B6D4" fill-opacity="0.12"/>
<rect x="96" y="70" width="290" height="62" rx="31" fill="#FFFFFF" fill-opacity="0.12"/>${text(130, 112, 34, '#E2E8F0', 'CDC Academy', ' font-weight="700"')}
${text(W - 96, 112, 32, '#94A3B8', `${labels.tutorial} · ${f.slideIndex + 1}/${f.slideCount}`, ' text-anchor="end"')}
${body}
<rect x="${(W - 1560) / 2}" y="${boxY}" width="1560" height="${boxH}" rx="30" fill="#020617" fill-opacity="0.74" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="2"/>
${cap.map((l, i) => text(W / 2, boxY + 30 + captionFont * 1.05 + i * captionFont * 1.4, captionFont, '#FFFFFF', l, ' text-anchor="middle"')).join('\n')}
<rect x="96" y="${H - 72}" width="${W - 192}" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.15"/>
<rect x="96" y="${H - 72}" width="${Math.round(((W - 192) * (f.slideIndex + (f.captionIndex + 1) / Math.max(1, f.captionCount))) / f.slideCount)}" height="8" rx="4" fill="#22D3EE"/>
</svg>`;
}
