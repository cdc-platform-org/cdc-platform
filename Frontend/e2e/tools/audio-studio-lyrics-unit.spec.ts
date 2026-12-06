/**
 * The karaoke lyrics logic without a browser: the model and its clock lookup, .lrc reading and writing, matching pasted lyrics
 * to a (noisy) transcript, lines from a transcript, and tap-to-sync. The screen and the video are in audio-studio-karaoke.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { alignPasted, linesFromTranscript, matchWords, similarity, type TimedWord } from '../../src/components/audioStudio/lyrics/align';
import { parseLrc, toLrc } from '../../src/components/audioStudio/lyrics/lrc';
import {
  MIN_WORD_SEC, cursorAt, distributeByLength, normalizeToken, shift, splitLines, tidy, toPlainText, wordCount,
  type Lyrics,
} from '../../src/components/audioStudio/lyrics/model';
import { applyLineTaps, applyWordTaps } from '../../src/components/audioStudio/lyrics/tapSync';

const word = (text: string, start: number, end: number) => ({ text, start, end });
const sample: Lyrics = tidy({
  lines: [
    { start: 1, end: 3, words: [word('Hello', 1, 1.8), word('world', 1.8, 3)] },
    { start: 4, end: 6, words: [word('Sing', 4, 4.5), word('along', 4.5, 5), word('now', 5, 6)] },
  ],
});

function assertOrdered(lyrics: Lyrics) {
  let cursor = 0;
  for (const line of lyrics.lines) {
    for (const w of line.words) {
      expect(w.start).toBeGreaterThanOrEqual(cursor - 1e-9);
      expect(w.end - w.start).toBeGreaterThanOrEqual(MIN_WORD_SEC - 1e-9);
      cursor = w.end;
    }
    expect(line.start).toBe(line.words[0].start);
    expect(line.end).toBe(line.words[line.words.length - 1].end);
  }
}

test.describe('lyrics model', () => {
  test('splits pasted text into lines and words, dropping blank lines', () => {
    expect(splitLines('  Hello   world \n\n\nSecond\tline  here\r\n')).toEqual([['Hello', 'world'], ['Second', 'line', 'here']]);
    expect(splitLines('   \n  ')).toEqual([]);
  });

  test('normalises words for comparison: case, punctuation and Georgian text', () => {
    expect(normalizeToken('Hello,')).toBe('hello');
    expect(normalizeToken('"Don\'t!"')).toBe('dont');
    expect(normalizeToken('სიყვარული,')).toBe('სიყვარული');
    expect(normalizeToken('ÉCOLE')).toBe('école');
  });

  test('spreads words over a span in proportion to their length and fills it exactly', () => {
    const words = distributeByLength(['a', 'bbb', 'cc'], 10, 16);
    expect(words[0].start).toBe(10);
    expect(words[words.length - 1].end).toBeCloseTo(16, 9);
    expect(words[1].end - words[1].start).toBeCloseTo(3, 9); // 3 of 6 letters -> half of the 6 s
    for (let i = 1; i < words.length; i += 1) expect(words[i].start).toBeCloseTo(words[i - 1].end, 9);
  });

  test('tidy makes overlapping or too-short words ordered and at least the minimum length', () => {
    const messy: Lyrics = { lines: [{ start: 0, end: 0, words: [word('a', 1, 1), word('b', 0.5, 0.6), word('c', 3, 2)] }] };
    const fixed = tidy(messy);
    assertOrdered(fixed);
    expect(fixed.lines[0].words[1].start).toBeGreaterThanOrEqual(fixed.lines[0].words[0].end);
  });

  test('shift moves every time and never goes below zero', () => {
    const moved = shift(sample, -2);
    expect(moved.lines[0].start).toBe(0);
    expect(moved.lines[1].start).toBe(2);
    expect(toPlainText(moved)).toBe('Hello world\nSing along now');
    expect(wordCount(moved)).toBe(5);
  });

  test('finds the line, word and progress at any time', () => {
    expect(cursorAt(sample, 0.5)).toEqual({ line: -1, word: -1, wordProgress: 0 });
    expect(cursorAt(sample, 1.4)).toMatchObject({ line: 0, word: 0 });
    expect(cursorAt(sample, 1.4).wordProgress).toBeCloseTo(0.5, 2);
    expect(cursorAt(sample, 2.5)).toMatchObject({ line: 0, word: 1 });
    // Between the lines the last line stays current and its last word is fully sung.
    expect(cursorAt(sample, 3.5)).toEqual({ line: 0, word: 1, wordProgress: 1 });
    expect(cursorAt(sample, 4.2)).toMatchObject({ line: 1, word: 0 });
    expect(cursorAt(sample, 100)).toEqual({ line: 1, word: 2, wordProgress: 1 });
    expect(cursorAt({ lines: [] }, 3)).toEqual({ line: -1, word: -1, wordProgress: 0 });
  });
});

test.describe('.lrc files', () => {
  test('reads line times, repeated tags, metadata and a BOM', () => {
    const lyrics = parseLrc('﻿[ar:Someone]\n[ti:Song]\n[00:12.50]First line here\n[00:20.00]Second line\n[00:30.00][01:00.00]Chorus\n');
    expect(lyrics.lines.map((l) => l.start)).toEqual([12.5, 20, 30, 60]);
    expect(toPlainText(lyrics)).toBe('First line here\nSecond line\nChorus\nChorus');
    assertOrdered(lyrics);
    // The words of a line share the time up to the next line.
    expect(lyrics.lines[0].end).toBeLessThanOrEqual(20);
    expect(lyrics.lines[0].words).toHaveLength(3);
  });

  test('reads word times of enhanced .lrc', () => {
    const lyrics = parseLrc('[00:10.00]<00:10.00>Twin <00:10.50>kle <00:11.25>star\n[00:13.00]<00:13.00>Next\n');
    expect(lyrics.lines[0].words.map((w) => w.start)).toEqual([10, 10.5, 11.25]);
    expect(lyrics.lines[0].words[2].end).toBeCloseTo(13, 5); // the last word lasts until the next line starts
    assertOrdered(lyrics);
  });

  test('writes and reads back, at line level and at word level', () => {
    const plain = toLrc(sample, { title: 'My song', artist: 'Me' });
    expect(plain).toContain('[ti:My song]');
    expect(plain).toContain('[00:01.00]Hello world');
    const again = parseLrc(plain);
    expect(toPlainText(again)).toBe(toPlainText(sample));
    expect(again.lines.map((l) => l.start)).toEqual([1, 4]);

    const enhanced = toLrc(sample, { wordLevel: true });
    expect(enhanced).toContain('<00:01.80>world');
    const back = parseLrc(enhanced);
    expect(back.lines[0].words.map((w) => w.start)).toEqual([1, 1.8]);
    expect(back.lines[1].words.map((w) => w.start)).toEqual([4, 4.5, 5]);
  });

  test('an empty time tag ends the line before it; without one a long break is not "sung"', () => {
    const marked = parseLrc('[00:10.00]one two three four\n[00:13.00]\n[00:30.00]five six\n');
    expect(marked.lines[0].end).toBe(13);
    expect(marked.lines[0].words[3].end).toBe(13);
    // No end tag: the line would last 20 s until the next one starts; it is cut at 8 s so the words do not crawl through the break.
    const unmarked = parseLrc('[00:10.00]one two three four\n[00:30.00]five six\n');
    expect(unmarked.lines[0].end).toBe(18);
    // The last timed word is cut too (2.5 s), a normal gap before the next line is kept as it is.
    const enhanced = parseLrc('[00:10.00]<00:10.00>one <00:11.00>two\n[00:30.00]<00:30.00>x\n[00:31.00]<00:31.00>y\n');
    expect(enhanced.lines[0].words[1].end).toBe(13.5);
    expect(enhanced.lines[1].words[0].end).toBe(31);
  });

  test('writes an end tag after a pause and after the last line, so the timing survives a round trip', () => {
    const original = parseLrc('[00:10.00]one two\n[00:12.00]\n[00:20.00]three four\n[00:22.50]\n');
    expect(original.lines.map((l) => [l.start, l.end])).toEqual([[10, 12], [20, 22.5]]);
    const text = toLrc(original);
    expect(text).toContain('[00:12.00]\n');
    expect(text.trimEnd().endsWith('[00:22.50]')).toBe(true);
    expect(parseLrc(text).lines.map((l) => [l.start, l.end])).toEqual([[10, 12], [20, 22.5]]);
    // Lines that follow each other need no end tag between them.
    const continuous = parseLrc('[00:10.00]a b\n[00:12.00]c d\n[00:14.00]\n');
    const tags = toLrc(continuous).split('\n').filter((row) => /^\[\d\d:\d\d\.\d\d\]$/u.test(row));
    expect(tags).toEqual(['[00:14.00]']);
  });

  test('keeps Georgian text and ignores lines without text', () => {
    const lyrics = parseLrc('[00:01.00]სიყვარული არის\n[00:05.00]\n[00:06.00]ცეცხლი\nno tag here\n');
    expect(toPlainText(lyrics)).toBe('სიყვარული არის\nცეცხლი');
  });
});

test.describe('matching pasted lyrics to a transcript', () => {
  test('equal words are 1, a typo is close, different words are not', () => {
    expect(similarity('love', 'love')).toBe(1);
    expect(similarity('love', 'lovee')).toBeGreaterThan(0.75);
    expect(similarity('love', 'hate')).toBeLessThan(0.5);
    expect(similarity('', 'x')).toBe(0);
  });

  test('matches in order despite missing, extra and misheard words', () => {
    const pasted = ['the', 'sun', 'is', 'shining', 'on', 'you'];
    const heard = ['the', 'sun', 'shinning', 'um', 'on', 'you'];
    expect(matchWords(pasted, heard)).toEqual([0, 1, -1, 2, 4, 5]);
  });

  const transcript: TimedWord[] = [
    word('the', 10, 10.2), word('sun', 10.3, 10.8), word('shinning', 11.5, 12), word('on', 12.1, 12.3), word('you', 12.4, 13),
    word('and', 14, 14.2), word('i', 14.3, 14.4), word('smile', 14.5, 15.2),
  ];

  test('puts the transcript times on the pasted words and spreads the unmatched ones between their neighbours', () => {
    const result = alignPasted('The sun is shining on you,\nAnd I smile', transcript, 60);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [first, second] = result.lyrics.lines;
    expect(first.words.map((w) => w.text)).toEqual(['The', 'sun', 'is', 'shining', 'on', 'you,']);
    expect(first.words[0].start).toBe(10);
    expect(first.words[3].start).toBe(11.5); // "shining" took the time of "shinning"
    // "is" was not heard: it sits between "sun" (ends 10.8) and "shinning" (starts 11.5).
    expect(first.words[2].start).toBeGreaterThanOrEqual(10.8 - 1e-9);
    expect(first.words[2].end).toBeLessThanOrEqual(11.5 + 1e-9);
    expect(second.words[0].start).toBe(14);
    expect(result.ratio).toBeGreaterThan(0.8);
    assertOrdered(result.lyrics);
  });

  test('refuses a transcript of something else instead of inventing times', () => {
    const result = alignPasted('completely unrelated words that were never sung here', transcript, 60);
    expect(result).toEqual({ ok: false, reason: 'LOW_MATCH' });
  });

  test('reports empty input, and text that is too long for an exact match', () => {
    expect(alignPasted('   ', transcript, 60)).toEqual({ ok: false, reason: 'EMPTY' });
    expect(alignPasted('words', [], 60)).toEqual({ ok: false, reason: 'EMPTY' });
    const long = Array.from({ length: 3000 }, (_, i) => `w${i}`).join(' ');
    const heard = Array.from({ length: 3000 }, (_, i) => word(`w${i}`, i, i + 0.5));
    expect(alignPasted(long, heard, 4000)).toEqual({ ok: false, reason: 'TOO_LARGE' });
  });

  test('works on Georgian lyrics', () => {
    const heard: TimedWord[] = [word('მიყვარხარ', 3, 3.8), word('ჩემო', 4, 4.4), word('სამშობლო', 4.5, 5.5)];
    const result = alignPasted('მიყვარხარ, ჩემო სამშობლო!', heard, 30);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.matched).toBe(3);
    expect(result.lyrics.lines[0].words.map((w) => w.start)).toEqual([3, 4, 4.5]);
  });

  test('builds lines from a transcript alone, cutting at pauses and at nine words', () => {
    const words: TimedWord[] = [word('a', 0, 0.3), word('b', 0.4, 0.7), word('c', 3, 3.3), word('d', 3.4, 3.7)];
    const lyrics = linesFromTranscript(words);
    expect(lyrics.lines.map((l) => l.words.map((w) => w.text))).toEqual([['a', 'b'], ['c', 'd']]);
    const many = Array.from({ length: 20 }, (_, i) => word(`w${i}`, i * 0.4, i * 0.4 + 0.3));
    expect(linesFromTranscript(many).lines.map((l) => l.words.length)).toEqual([9, 9, 2]);
  });
});

test.describe('tap-to-sync', () => {
  test('one tap per line times each line until the next tap', () => {
    const lyrics = applyLineTaps('first line here\nsecond one\nthird', [2, 6, 10]);
    expect(lyrics.lines.map((l) => l.start)).toEqual([2, 6, 10]);
    expect(lyrics.lines[0].end).toBeCloseTo(5.95, 2);
    expect(lyrics.lines[2].end - lyrics.lines[2].start).toBeGreaterThan(1); // the last line has no next tap: it gets a default
    expect(lyrics.lines[0].words).toHaveLength(3);
    assertOrdered(lyrics);
  });

  test('a long instrumental break is not covered by the line before it', () => {
    const lyrics = applyLineTaps('one\ntwo', [1, 60]);
    expect(lyrics.lines[0].end).toBeLessThanOrEqual(9);
  });

  test('fewer taps than lines keeps only the lines that were tapped', () => {
    const lyrics = applyLineTaps('one\ntwo\nthree', [1, 4]);
    expect(lyrics.lines).toHaveLength(2);
  });

  test('one tap per word follows the words across lines', () => {
    const lyrics = applyWordTaps('a b\nc d e', [1, 1.5, 2, 2.4, 2.9]);
    expect(lyrics.lines.map((l) => l.words.map((w) => w.start))).toEqual([[1, 1.5], [2, 2.4, 2.9]]);
    assertOrdered(lyrics);
    expect(applyWordTaps('a b c', [1]).lines[0].words).toHaveLength(1);
  });
});
