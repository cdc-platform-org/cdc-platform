/**
 * Draws one frame of the karaoke screen on a 2D canvas: the line being sung large in the middle with the sung part of each
 * word wiped in colour, the previous and next lines small above and below, a 3-2-1 countdown before a line that starts after
 * a pause, the song title and (optionally) the chord now and next. The live screen calls this every animation frame and the
 * video export calls it once per video frame, so what you see is what the file contains. Works for landscape (16:9) and
 * portrait (9:16). Layout maths is in layout.ts; the text comes from lyrics/model.ts.
 */
import { cursorAt, type LyricLine, type Lyrics } from '../lyrics/model';
import { fitLine, focusLine, type Measure } from './layout';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface KaraokeTheme {
  background: [string, string];
  /** Words not sung yet. */
  text: string;
  /** The wiped (sung) part of a word. */
  sung: string;
  /** Previous and upcoming lines, the title. */
  dim: string;
  accent: string;
  /** CSS font-family list; must include a font with Georgian letters (Sylfaen on Windows, Noto Sans Georgian elsewhere). */
  family: string;
}

export const DEFAULT_THEME: KaraokeTheme = {
  background: ['#1e1b4b', '#0e7490'],
  text: '#ffffff',
  sung: '#fde047',
  dim: 'rgba(255,255,255,0.55)',
  accent: '#22d3ee',
  family: '"Noto Sans Georgian", "Segoe UI", Sylfaen, system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif',
};

export interface KaraokeFrame {
  lyrics: Lyrics;
  /** Seconds on the ORIGINAL timeline (the stem mixer's speed change is already applied by the caller). */
  songTime: number;
  title?: string;
  chord?: { now: string | null; next: string | null } | null;
  /** Shown when there are no lyrics yet. */
  emptyText?: string;
}

const SPACE = ' ';
const font = (theme: KaraokeTheme, size: number) => `800 ${Math.round(size)}px ${theme.family}`;

/** Fits the text to the canvas: the main size follows the shorter side, so a phone-shaped video gets the same relative look. */
function sizes(width: number, height: number) {
  const unit = Math.min(width, height);
  const portrait = height > width;
  return {
    main: unit * (portrait ? 0.092 : 0.1),
    minMain: unit * 0.045,
    side: unit * 0.05,
    margin: width * 0.07,
    title: unit * 0.032,
    chord: unit * 0.07,
  };
}

function measurer(ctx: Ctx2D, theme: KaraokeTheme): Measure {
  return (text, size) => {
    ctx.font = font(theme, size);
    return ctx.measureText(text).width;
  };
}

interface DrawnRow {
  /** Word indexes in this row. */
  indexes: number[];
  y: number;
}

function drawLine(
  ctx: Ctx2D, theme: KaraokeTheme, measure: Measure, line: LyricLine, centerX: number, centerY: number,
  maxWidth: number, maxSize: number, minSize: number, maxRows: number,
  colours: { base: string; sung: string }, state: { word: number; progress: number } | null, alpha: number,
): number {
  const texts = line.words.map((w) => w.text);
  const fit = fitLine(texts, maxWidth, maxSize, minSize, maxRows, measure);
  const rowHeight = fit.size * 1.28;
  const top = centerY - (rowHeight * (fit.rows.length - 1)) / 2;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = font(theme, fit.size);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const spaceWidth = ctx.measureText(SPACE).width;
  const rows: DrawnRow[] = fit.rows.map((indexes, r) => ({ indexes, y: top + r * rowHeight }));
  for (const row of rows) {
    const widths = row.indexes.map((i) => ctx.measureText(texts[i]).width);
    const total = widths.reduce((s, w) => s + w, 0) + spaceWidth * (row.indexes.length - 1);
    let x = centerX - total / 2;
    row.indexes.forEach((wordIndex, k) => {
      const text = texts[wordIndex];
      const w = widths[k];
      // A dark outline keeps the text readable on any part of the gradient.
      ctx.lineWidth = Math.max(2, fit.size * 0.1);
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.strokeText(text, x, row.y);
      ctx.fillStyle = colours.base;
      ctx.fillText(text, x, row.y);
      const sungFraction = !state ? 0 : wordIndex < state.word ? 1 : wordIndex === state.word ? state.progress : 0;
      if (sungFraction > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(x - 2, row.y - fit.size * 1.1, w * sungFraction + 2, fit.size * 1.5);
        ctx.clip();
        ctx.fillStyle = colours.sung;
        ctx.fillText(text, x, row.y);
        ctx.restore();
      }
      x += w + spaceWidth;
    });
  }
  ctx.restore();
  return fit.rows.length * rowHeight;
}

function drawCountdown(ctx: Ctx2D, theme: KaraokeTheme, x: number, y: number, count: number, size: number): void {
  const radius = size * 0.28;
  const gap = radius * 3;
  const startX = x - gap;
  ctx.save();
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(startX + i * gap, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = i < count ? theme.accent : 'rgba(255,255,255,0.22)';
    ctx.fill();
  }
  ctx.restore();
}

export function drawKaraokeFrame(ctx: Ctx2D, width: number, height: number, frame: KaraokeFrame, theme: KaraokeTheme = DEFAULT_THEME): void {
  const s = sizes(width, height);
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, theme.background[0]);
  gradient.addColorStop(1, theme.background[1]);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const measure = measurer(ctx, theme);
  const maxWidth = width - s.margin * 2;
  const centerX = width / 2;
  const middle = height * 0.5;

  // Title and chords sit in the corners, out of the way of the lyrics.
  ctx.save();
  ctx.textBaseline = 'top';
  if (frame.title) {
    ctx.font = font(theme, s.title);
    ctx.fillStyle = theme.dim;
    ctx.textAlign = 'left';
    ctx.fillText(frame.title, s.margin * 0.6, s.margin * 0.5, width * 0.55);
  }
  if (frame.chord?.now) {
    ctx.font = font(theme, s.chord);
    ctx.textAlign = 'right';
    ctx.fillStyle = theme.sung;
    ctx.fillText(frame.chord.now, width - s.margin * 0.6, s.margin * 0.35);
    if (frame.chord.next) {
      ctx.font = font(theme, s.title);
      ctx.fillStyle = theme.dim;
      ctx.fillText(`› ${frame.chord.next}`, width - s.margin * 0.6, s.margin * 0.35 + s.chord * 1.1);
    }
  }
  ctx.restore();

  const lines = frame.lyrics.lines;
  if (lines.length === 0) {
    if (frame.emptyText) {
      ctx.save();
      ctx.font = font(theme, s.side);
      ctx.fillStyle = theme.dim;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(frame.emptyText, centerX, middle, maxWidth);
      ctx.restore();
    }
    return;
  }

  const focus = focusLine(frame.lyrics, frame.songTime);
  const cursor = cursorAt(frame.lyrics, frame.songTime);
  const current = lines[focus.line];
  const state = focus.active ? { word: cursor.word, progress: cursor.wordProgress } : null;
  // The line sung (or coming up) is drawn first so the rows above and below can be placed around its real height.
  const height1 = drawLine(ctx, theme, measure, current, centerX, middle, maxWidth, s.main, s.minMain, 2, { base: theme.text, sung: theme.sung }, state, 1);

  if (focus.countdown > 0) drawCountdown(ctx, theme, centerX, middle - height1 / 2 - s.main * 0.9, focus.countdown, s.main);

  const gap = s.side * 0.9;
  const previous = lines[focus.line - 1];
  if (previous) drawLine(ctx, theme, measure, previous, centerX, middle - height1 / 2 - gap - s.side * 0.6, maxWidth, s.side, s.side * 0.6, 1, { base: theme.dim, sung: theme.dim }, null, 0.7);
  const after = lines[focus.line + 1];
  let below = middle + height1 / 2 + gap + s.side * 0.6;
  if (after) {
    const used = drawLine(ctx, theme, measure, after, centerX, below, maxWidth, s.side * 1.1, s.side * 0.6, 1, { base: theme.text, sung: theme.text }, null, 0.8);
    below += used + gap * 0.4;
    const third = lines[focus.line + 2];
    if (third) drawLine(ctx, theme, measure, third, centerX, below, maxWidth, s.side * 0.9, s.side * 0.55, 1, { base: theme.dim, sung: theme.dim }, null, 0.5);
  }
}
