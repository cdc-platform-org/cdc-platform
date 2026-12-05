/**
 * CNC studio: typesetting for the "Text & signs" tab. Text -> glyph outlines in millimetres (y down), with size,
 * letter spacing, line spacing, alignment and an optional arc (curved text on a circle).
 * Exports: TextLayoutInput, layoutText.
 * Glyph outlines come from opentype.js (fonts.ts); curves are flattened to ~0.05 mm chords. Bending works point by
 * point (every point is moved to its own angle on the circle), so long letters bend with the arc instead of
 * standing on it as straight blocks.
 */
import type opentype from 'opentype.js';
import { fontMetrics, glyphFor, prepareText, type FontId } from './fonts';
import type { Pt } from './types';

export interface TextLayoutInput {
  text: string;
  fontId: FontId;
  /** Font size in mm (the em square; capital letters are ~70% of it). */
  sizeMm: number;
  /** Extra space between letters, in em (0 = the font's own spacing). */
  letterSpacing: number;
  /** Baseline-to-baseline distance in em. */
  lineSpacing: number;
  align: 'left' | 'center' | 'right';
  /** -100..100: share of a full circle the first line spans (positive arches up, negative smiles). 0 = straight. */
  curve: number;
}

interface PlacedGlyph { glyph: opentype.Glyph; font: opentype.Font; x: number }

/** One opentype path -> closed polygons (curves flattened). */
function flatten(cmds: opentype.PathCommand[], chordMm: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  let last: Pt = [0, 0];
  const steps = (a: Pt, b: Pt, c?: Pt, d?: Pt) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) + (c ? Math.hypot(c[0] - b[0], c[1] - b[1]) : 0) + (d && c ? Math.hypot(d[0] - c[0], d[1] - c[1]) : 0);
    return Math.max(2, Math.min(48, Math.ceil(len / chordMm)));
  };
  for (const cmd of cmds) {
    if (cmd.type === 'M') {
      if (cur.length > 2) out.push(cur);
      cur = [[cmd.x, cmd.y]];
      last = [cmd.x, cmd.y];
    } else if (cmd.type === 'L') {
      cur.push([cmd.x, cmd.y]); last = [cmd.x, cmd.y];
    } else if (cmd.type === 'Q') {
      const c: Pt = [cmd.x1, cmd.y1]; const e: Pt = [cmd.x, cmd.y];
      const n = steps(last, c, e);
      for (let i = 1; i <= n; i += 1) {
        const t = i / n; const u = 1 - t;
        cur.push([u * u * last[0] + 2 * u * t * c[0] + t * t * e[0], u * u * last[1] + 2 * u * t * c[1] + t * t * e[1]]);
      }
      last = e;
    } else if (cmd.type === 'C') {
      const c1: Pt = [cmd.x1, cmd.y1]; const c2: Pt = [cmd.x2, cmd.y2]; const e: Pt = [cmd.x, cmd.y];
      const n = steps(last, c1, c2, e);
      for (let i = 1; i <= n; i += 1) {
        const t = i / n; const u = 1 - t;
        const a = u * u * u; const b = 3 * u * u * t; const c = 3 * u * t * t; const d = t * t * t;
        cur.push([a * last[0] + b * c1[0] + c * c2[0] + d * e[0], a * last[1] + b * c1[1] + c * c2[1] + d * e[1]]);
      }
      last = e;
    } else if (cmd.type === 'Z') {
      if (cur.length > 2) out.push(cur);
      cur = [];
    }
  }
  if (cur.length > 2) out.push(cur);
  return out;
}

/** Lays out the text; returns glyph contours in mm with y down (the first baseline at y = ascender). */
export function layoutText(input: TextLayoutInput): Pt[][] {
  const size = input.sizeMm;
  const chord = Math.max(0.03, size / 400);
  const lines = prepareText(input.fontId, input.text).replace(/\r/g, '').split('\n');
  const { ascender } = fontMetrics(input.fontId);
  const lineHeight = input.lineSpacing * size;

  const placed: Array<{ glyphs: PlacedGlyph[]; width: number }> = lines.map((line) => {
    const glyphs: PlacedGlyph[] = [];
    let x = 0;
    let prev: PlacedGlyph | null = null;
    for (const char of Array.from(line)) {
      const { font, glyph } = glyphFor(input.fontId, char);
      const scale = size / font.unitsPerEm;
      if (prev && prev.font === font) x += font.getKerningValue(prev.glyph, glyph) * scale;
      const g: PlacedGlyph = { glyph, font, x };
      glyphs.push(g);
      x += (glyph.advanceWidth ?? font.unitsPerEm * 0.5) * scale + input.letterSpacing * size;
      prev = g;
    }
    // The spacing after the last letter is not part of the line.
    const width = glyphs.length ? x - input.letterSpacing * size : 0;
    return { glyphs, width };
  });
  const maxWidth = Math.max(0, ...placed.map((l) => l.width));
  const angle = (Math.max(-100, Math.min(100, input.curve)) / 100) * Math.PI * 2;
  const curved = Math.abs(angle) > 1e-3 && maxWidth > 0;
  const radius0 = curved ? maxWidth / Math.abs(angle) : 0;
  const baseline0 = ascender * size;

  const contours: Pt[][] = [];
  placed.forEach((line, i) => {
    const baseline = baseline0 + i * lineHeight;
    // Straight text is aligned in the block; curved lines are centred on the arc.
    const shift = curved ? -line.width / 2 : input.align === 'center' ? (maxWidth - line.width) / 2 : input.align === 'right' ? maxWidth - line.width : 0;
    let warp: (p: Pt) => Pt = (p) => p;
    if (curved) {
      if (angle > 0) {
        // Arch: the circle's centre is below the text; lower lines sit on smaller circles.
        const cy = baseline0 + radius0;
        const r = Math.max(lineHeight * 0.5, cy - baseline);
        warp = ([x, y]) => { const v = baseline - y; const t = x / r; return [(r + v) * Math.sin(t), cy - (r + v) * Math.cos(t)]; };
      } else {
        // Smile: the centre is above the text; letters point towards it.
        const cy = baseline0 - radius0;
        const r = Math.max(lineHeight * 0.5, baseline - cy);
        warp = ([x, y]) => { const v = baseline - y; const t = x / r; return [(r - v) * Math.sin(t), cy + (r - v) * Math.cos(t)]; };
      }
    }
    for (const g of line.glyphs) {
      const path = g.glyph.getPath(g.x + shift, baseline, size);
      for (const poly of flatten(path.commands, chord)) contours.push(curved ? poly.map(warp) : poly);
    }
  });
  return contours;
}
