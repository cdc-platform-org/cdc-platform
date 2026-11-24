/**
 * Brand-kit typography: text -> SVG <path> outlines from bundled fonts, so
 * Georgian renders identically on Windows dev machines and the Linux
 * container (sharp/librsvg would otherwise fall back to system fonts and draw
 * tofu boxes). Exports: measureText, wrapText, textLine, textBlock, TextStyle.
 *
 * Fonts: @fontsource noto-serif-georgian (display) and noto-sans-georgian
 * (text), each split into Georgian, Latin and Latin-ext subset WOFFs per weight.
 * A string is split into script runs and each run is laid out with fontkit
 * (kerning included). PR 88's cmo/typography.ts stays for its own callers.
 */
import fs from 'fs';
import fontkit from '@pdf-lib/fontkit';
import { FontFamily } from './config';

type Face = ReturnType<typeof fontkit.create>;
export type Weight = 300 | 400 | 500 | 600 | 700;

export interface TextStyle {
  family: FontFamily;
  weight?: Weight;
  size: number; // px (em size)
  color: string;
  letterSpacing?: number; // em fraction, e.g. 0.18 for tracked caps
  opacity?: number;
}

const faces = new Map<string, Face>();
type Subset = 'georgian' | 'latin' | 'latin-ext';
function face(family: FontFamily, weight: Weight, script: Subset): Face {
  const key = `${family}-${script}-${weight}`;
  let f = faces.get(key);
  if (!f) {
    f = fontkit.create(fs.readFileSync(require.resolve(`@fontsource/${family}/files/${family}-${script}-${weight}-normal.woff`)));
    faces.set(key, f);
  }
  return f;
}

const GEORGIAN = /\p{Script=Georgian}/u;

interface Run { script: Subset; text: string }
function runs(text: string, family: FontFamily, weight: Weight): Run[] {
  const out: Run[] = [];
  for (const ch of text) {
    // Georgian letters use the Georgian subset; spaces, digits and punctuation the
    // Latin one; anything else (e.g. the lari sign U+20BE) the latin-ext subset.
    const cp = ch.codePointAt(0)!;
    const script: Subset = GEORGIAN.test(ch) ? 'georgian' : face(family, weight, 'latin').hasGlyphForCodePoint(cp) ? 'latin' : 'latin-ext';
    const last = out[out.length - 1];
    if (last && last.script === script) last.text += ch;
    else out.push({ script, text: ch });
  }
  return out;
}

interface Placed { d: string; x: number; scale: number }

/** Glyph outlines with absolute x offsets in px (baseline at y=0). */
function layout(text: string, style: TextStyle): { glyphs: Placed[]; width: number } {
  const weight = style.weight ?? 400;
  const spacing = (style.letterSpacing ?? 0) * style.size;
  const glyphs: Placed[] = [];
  let x = 0;
  for (const run of runs(text, style.family, weight)) {
    const f = face(style.family, weight, run.script);
    const scale = style.size / f.unitsPerEm;
    const result = f.layout(run.text);
    result.glyphs.forEach((glyph, i) => {
      const d = glyph.path.toSVG();
      if (d) glyphs.push({ d, x, scale });
      x += (result.positions[i]?.xAdvance ?? glyph.advanceWidth) * scale + spacing;
    });
  }
  return { glyphs, width: Math.max(0, x - spacing) };
}

export function measureText(text: string, style: TextStyle): number {
  return layout(text, style).width;
}

/** Greedy word wrap; the last allowed line gets an ellipsis when text is cut. */
export function wrapText(text: string, style: TextStyle, maxWidth: number, maxLines = 3): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (measureText(next, style) <= maxWidth || !line) {
      line = next;
      continue;
    }
    lines.push(line);
    line = words[i];
    if (lines.length === maxLines) {
      line = '';
      break;
    }
  }
  if (line) lines.push(line);
  const cut = lines.length > maxLines || lines.join(' ').length < words.join(' ').length;
  const kept = lines.slice(0, maxLines);
  if (cut && kept.length) {
    let last = kept[kept.length - 1];
    while (last.length > 1 && measureText(`${last}…`, style) > maxWidth) last = last.slice(0, -1).trimEnd();
    kept[kept.length - 1] = `${last}…`;
  }
  // A single word wider than the box is scaled down by textLine's fit instead.
  return kept;
}

export type Align = 'left' | 'center' | 'right';

/** One line of outlined text; x is the left/centre/right anchor by `align`. */
export function textLine(text: string, x: number, baseline: number, style: TextStyle, align: Align = 'left', maxWidth?: number): string {
  const { glyphs, width } = layout(text, style);
  const fit = maxWidth && width > maxWidth ? maxWidth / width : 1;
  const w = width * fit;
  const left = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  const paths = glyphs
    .map((g) => `<path transform="translate(${(g.x * fit).toFixed(2)} 0) scale(${(g.scale * fit).toFixed(5)} ${(-g.scale * fit).toFixed(5)})" d="${g.d}"/>`)
    .join('');
  const opacity = style.opacity != null ? ` opacity="${style.opacity}"` : '';
  return `<g data-role="text" fill="${style.color}"${opacity} transform="translate(${left.toFixed(2)} ${baseline.toFixed(2)})">${paths}</g>`;
}

/** Wrapped paragraph; returns the SVG and the height it used. */
export function textBlock(
  text: string,
  x: number,
  top: number,
  style: TextStyle,
  opts: { maxWidth: number; lineHeight?: number; maxLines?: number; align?: Align }
): { svg: string; height: number; lines: string[] } {
  const lh = (opts.lineHeight ?? 1.25) * style.size;
  const lines = wrapText(text, style, opts.maxWidth, opts.maxLines ?? 3);
  const svg = lines.map((l, i) => textLine(l, x, top + style.size * 0.92 + i * lh, style, opts.align ?? 'left', opts.maxWidth)).join('');
  return { svg, height: lines.length ? (lines.length - 1) * lh + style.size * 1.2 : 0, lines };
}
