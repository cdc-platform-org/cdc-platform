/**
 * The karaoke screen's logic without a browser: how a line of lyrics is wrapped and sized (layout.ts), which line the screen
 * shows at a given moment, with the 3-2-1 countdown (focusLine), and the chord names that follow the key change
 * (chordLabel.ts). Drawing, the clock, tap-to-sync and the MP4 file are tested in a real browser in audio-studio-karaoke.spec.ts.
 */
import { expect, test } from '@playwright/test';
import type { ChordAnalysis } from '../../src/components/audioStudio/engine/chords';
import { chordLabelsAt } from '../../src/components/audioStudio/karaoke/chordLabel';
import { fitLine, focusLine, wrapRows, type Measure } from '../../src/components/audioStudio/karaoke/layout';
import { parseLrc } from '../../src/components/audioStudio/lyrics/lrc';

/** Every character is `size` * 0.5 wide, so the maths of the tests is easy to follow. */
const measure: Measure = (text, size) => text.length * size * 0.5;

test.describe('wrapping a line into rows', () => {
  const words = ['one', 'two', 'three', 'four', 'five', 'six'];

  test('a short line stays on one row', () => {
    expect(wrapRows(words, 10, 1000, measure)).toEqual([[0, 1, 2, 3, 4, 5]]);
  });

  test('two rows are balanced, not "as much as fits on the first row"', () => {
    // "one two three four five six" = 27 characters; a width of 17 characters needs two rows, and the greedy wrap would
    // put "one two three four" (18) ... so balance them: 3 + 3 words.
    const rows = wrapRows(words, 10, 17 * 5, measure);
    expect(rows).toHaveLength(2);
    const widths = rows.map((row) => measure(row.map((i) => words[i]).join(' '), 10));
    expect(Math.abs(widths[0] - widths[1])).toBeLessThan(measure('xxxxx', 10));
  });

  test('every word appears exactly once and in order', () => {
    for (const maxWidth of [40, 80, 120, 200]) {
      expect(wrapRows(words, 10, maxWidth, measure).flat()).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  test('a word wider than the box sits alone in its row instead of vanishing', () => {
    const rows = wrapRows(['hi', 'incomprehensibilities', 'ok'], 10, 50, measure);
    expect(rows.flat()).toEqual([0, 1, 2]);
    expect(rows.some((row) => row.length === 1 && row[0] === 1)).toBe(true);
  });

  test('no words, no rows', () => {
    expect(wrapRows([], 10, 100, measure)).toEqual([]);
  });
});

test.describe('fitting a line to the screen', () => {
  const words = ['twinkle', 'twinkle', 'little', 'star', 'how', 'i', 'wonder'];

  test('uses the biggest size that fits in the allowed rows', () => {
    const wide = fitLine(words, 10_000, 100, 20, 2, measure);
    expect(wide.size).toBe(100);
    expect(wide.rows).toHaveLength(1);
    // 40 characters: 2000 px at size 100, so two rows of about 1000 px do not fit in 800 px.
    const narrower = fitLine(words, 800, 100, 20, 2, measure);
    expect(narrower.rows.length).toBeLessThanOrEqual(2);
    expect(narrower.size).toBeLessThan(100);
    // One step bigger would not have fitted in two rows.
    expect(wrapRows(words, narrower.size + 2, 800, measure).length).toBeGreaterThan(2);
  });

  test('never goes below the minimum size, even when it cannot fit', () => {
    const fit = fitLine(words, 30, 100, 20, 1, measure);
    expect(fit.size).toBe(20);
    expect(fit.rows.flat()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

test.describe('which line the screen shows', () => {
  // Line 0: 10-13, line 1: 14-17, then a long break, line 2: 30-33.
  const lyrics = parseLrc('[00:10.00]one two\n[00:13.00]\n[00:14.00]three four\n[00:17.00]\n[00:30.00]five six\n[00:33.00]\n');

  test('before the first line the first line is "coming up", with a countdown in the last 3 seconds', () => {
    expect(focusLine(lyrics, 2)).toEqual({ line: 0, active: false, countdown: 0 });
    expect(focusLine(lyrics, 7.5)).toEqual({ line: 0, active: false, countdown: 3 });
    expect(focusLine(lyrics, 8.5)).toEqual({ line: 0, active: false, countdown: 2 });
    expect(focusLine(lyrics, 9.5)).toEqual({ line: 0, active: false, countdown: 1 });
  });

  test('while a line is sung it is the active one', () => {
    expect(focusLine(lyrics, 11)).toMatchObject({ line: 0, active: true, countdown: 0 });
    expect(focusLine(lyrics, 15)).toMatchObject({ line: 1, active: true });
  });

  test('a short pause keeps the old line, a long break switches to the upcoming line and counts down', () => {
    // Between line 0 (ends 13) and line 1 (starts 14): short, line 0 stays.
    expect(focusLine(lyrics, 13.5)).toMatchObject({ line: 0, active: true });
    // After line 1 (ends 17) the break to 30 is long: it lingers a moment, then the screen moves on.
    expect(focusLine(lyrics, 17.5)).toMatchObject({ line: 1, active: true });
    expect(focusLine(lyrics, 20)).toEqual({ line: 2, active: false, countdown: 0 });
    expect(focusLine(lyrics, 28.2)).toEqual({ line: 2, active: false, countdown: 2 });
    expect(focusLine(lyrics, 29.5)).toEqual({ line: 2, active: false, countdown: 1 });
  });

  test('after the last line it stays on the last line; empty lyrics have no line', () => {
    expect(focusLine(lyrics, 60)).toMatchObject({ line: 2, active: true });
    expect(focusLine({ lines: [] }, 5)).toEqual({ line: -1, active: false, countdown: 0 });
  });
});

test.describe('chord names on the karaoke screen', () => {
  const analysis: ChordAnalysis = {
    key: { key: { pitchClass: 0, mode: 'major' }, score: 0.9, confidence: 0.8 },
    segments: [
      { start: 0, end: 4, root: 0, quality: 'maj' }, // C
      { start: 4, end: 8, root: 9, quality: 'min' }, // Am
      { start: 8, end: 12, root: 5, quality: 'maj' }, // F
    ],
  };

  test('shows the chord now and the one coming next', () => {
    expect(chordLabelsAt(analysis, 1, 0)).toEqual({ now: 'C', next: 'Am' });
    expect(chordLabelsAt(analysis, 5, 0)).toEqual({ now: 'Am', next: 'F' });
    expect(chordLabelsAt(analysis, 9, 0)).toEqual({ now: 'F', next: null });
  });

  test('moves with the key change', () => {
    expect(chordLabelsAt(analysis, 1, 2)).toEqual({ now: 'D', next: 'Bm' });
    expect(chordLabelsAt(analysis, 1, -3)).toEqual({ now: 'A', next: 'F#m' });
  });

  test('spells the chords with flats when the new key is a flat key', () => {
    // C major up 5 semitones is F major (one flat): the old F chord becomes Bb.
    expect(chordLabelsAt(analysis, 9, 5).now).toBe('Bb');
    expect(chordLabelsAt(analysis, 1, 5).now).toBe('F');
  });

  test('nothing to show without an analysis or without chords', () => {
    expect(chordLabelsAt(null, 3, 0)).toEqual({ now: null, next: null });
    expect(chordLabelsAt({ key: null, segments: [] }, 3, 0)).toEqual({ now: null, next: null });
  });
});
