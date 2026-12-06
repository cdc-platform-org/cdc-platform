/**
 * The AI helpers of the Audio & Karaoke Studio without a browser or a server: which mixer track each AI stem goes to, the file
 * names handed to the loader, how the server's answer codes become messages, how a transcript becomes lyrics (pasted text timed,
 * or lyrics written from the recording), the language list, and reading the API's error answers. The panels, the job and the
 * mocked server are exercised in a real browser in audio-studio-ai.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { studioErrorOf } from '../../src/services/audioStudioService';
import { AI_LYRICS_ERRORS, LYRIC_LANGUAGES, applyTranscript, asLyricsError, defaultLanguage, localeOf } from '../../src/components/audioStudio/lyrics/aiLyrics';
import { songNameOf } from '../../src/components/audioStudio/stems/stemNames';
import { AI_STEM_ERRORS, AI_STEM_TRACK, asStemError, percent, stemFileName, usableStems } from '../../src/components/audioStudio/stems/aiStems';
import { TRACK_KEYS } from '../../src/components/audioStudio/stems/types';

const word = (text: string, start: number, end: number) => ({ text, start, end });

test.describe('AI stems: mapping and names', () => {
  test('every separator stem lands on a different, existing mixer track', () => {
    const tracks = Object.values(AI_STEM_TRACK);
    expect(new Set(tracks).size).toBe(tracks.length);
    for (const track of tracks) expect(TRACK_KEYS).toContain(track);
    expect(AI_STEM_TRACK.vocals).toBe('leadVocals');
    expect(AI_STEM_TRACK.piano).toBe('keys');
  });

  test('only stems the mixer knows are used, in the mixer order, whatever order or extras the worker sends', () => {
    expect(usableStems(['other', 'piano', 'vocals', 'drums', 'bass', 'guitar'])).toEqual(['vocals', 'drums', 'bass', 'guitar', 'piano', 'other']);
    expect(usableStems(['vocals', 'violin', '__proto__', 'drums'])).toEqual(['vocals', 'drums']);
    expect(usableStems([])).toEqual([]);
  });

  test('stem file names give the loader the song name back', () => {
    const name = stemFileName('My Song', 'drums');
    expect(name).toBe('My Song (Drums).flac');
    expect(songNameOf(name)).toBe('My Song');
    expect(songNameOf(stemFileName('Song (live) - remix', 'vocals'))).toBe('Song (live)');
  });

  test('file names are safe for any song name', () => {
    expect(stemFileName('a/b\\c:d*e?"f<g>h|i', 'bass')).toBe('a b c d e f g h i (Bass).flac');
    expect(stemFileName('   ', 'other')).toBe('song (Other).flac');
    expect(stemFileName('x'.repeat(300), 'piano').length).toBeLessThan(100);
  });

  test('answer codes: known ones are kept, the rest is a plain failure', () => {
    for (const code of AI_STEM_ERRORS) expect(asStemError(code)).toBe(code);
    expect(asStemError('JOB_NOT_FOUND')).toBe('JOB_EXPIRED');
    expect(asStemError('SOMETHING_NEW')).toBe('FAILED');
    expect(asStemError('')).toBe('FAILED');
    expect(asStemError('constructor')).toBe('FAILED');
  });

  test('the progress bar never goes backwards and stays within 0-100', () => {
    expect(percent(0.456)).toBe(46);
    expect(percent(0.2, 40)).toBe(40);
    expect(percent(5)).toBe(100);
    expect(percent(-1)).toBe(0);
    expect(percent(Number.NaN, 12)).toBe(12);
  });
});

test.describe('AI lyrics: what the transcript does to the lyrics box', () => {
  const transcript = [word('the', 10, 10.2), word('sun', 10.2, 10.8), word('is', 10.8, 11), word('shining', 11, 11.8), word('on', 12, 12.2), word('you', 12.2, 13)];

  test('pasted lyrics are timed and kept exactly as written', () => {
    const pasted = 'The sun is shining,\nOn you!';
    const result = applyTranscript(pasted, transcript, 60);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.mode).toBe('aligned');
    expect(result.text).toBe(pasted);
    expect(result.lyrics.lines).toHaveLength(2);
    expect(result.lyrics.lines[0].start).toBeCloseTo(10, 1);
    expect(result.matched).toBe(6);
    expect(result.total).toBe(6);
  });

  test('with no text pasted, the recognised words become the lyrics', () => {
    for (const blank of ['', '   ', '\n\n']) {
      const result = applyTranscript(blank, transcript, 60);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      expect(result.mode).toBe('transcribed');
      expect(result.text.replace(/\s+/gu, ' ').trim()).toBe('the sun is shining on you');
      expect(result.total).toBe(6);
    }
  });

  test('a transcript with no words means no singing was recognised, with or without pasted text', () => {
    expect(applyTranscript('hello world', [], 60)).toEqual({ ok: false, error: 'NO_SPEECH' });
    expect(applyTranscript('', [], 60)).toEqual({ ok: false, error: 'NO_SPEECH' });
  });

  test('lyrics that are not the song say so instead of inventing times', () => {
    expect(applyTranscript('completely unrelated words that were never sung here', transcript, 60)).toEqual({ ok: false, error: 'LOW_MATCH' });
  });

  test('lyrics too long to align are refused (tap along instead)', () => {
    const huge = Array.from({ length: 3000 }, (_, i) => `word${i}`).join(' ');
    const long = Array.from({ length: 3000 }, (_, i) => word(`word${i}`, i, i + 0.5));
    expect(applyTranscript(huge, long, 4000)).toEqual({ ok: false, error: 'TOO_LARGE' });
  });
});

test.describe('AI lyrics: languages and codes', () => {
  test('the language picker follows the screen language and falls back to automatic', () => {
    expect(defaultLanguage('ka')).toBe('ka');
    expect(defaultLanguage('de-DE')).toBe('de');
    expect(defaultLanguage('EN')).toBe('en');
    expect(defaultLanguage('ja')).toBe('auto');
    expect(defaultLanguage(undefined)).toBe('auto');
  });

  test('every screen language has a speech locale, automatic has none', () => {
    expect(localeOf('auto')).toBeNull();
    expect(localeOf('ka')).toBe('ka-GE');
    expect(localeOf('hy')).toBe('hy-AM');
    for (const entry of LYRIC_LANGUAGES) {
      if (entry.key === 'auto') continue;
      expect(entry.locale).toMatch(/^[a-z]{2}-[A-Z]{2}$/u);
      expect(entry.locale.startsWith(entry.key)).toBe(true);
      expect(entry.native.length).toBeGreaterThan(2);
    }
    expect(LYRIC_LANGUAGES.map((l) => l.key)).toEqual(['auto', 'ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az']);
  });

  test('answer codes: known ones are kept, the rest is a plain failure', () => {
    for (const code of AI_LYRICS_ERRORS) expect(asLyricsError(code)).toBe(code);
    expect(asLyricsError('SOMETHING_NEW')).toBe('FAILED');
    expect(asLyricsError('toString')).toBe('FAILED');
  });
});

test.describe('reading the API error answers', () => {
  const answer = (status: number, data: unknown) => ({ response: { status, data } });

  test('the code, and the credit numbers when the server gives them', async () => {
    expect(await studioErrorOf(answer(429, { code: 'CREDITS_EXHAUSTED', needed: 8, available: 3 }))).toEqual({ code: 'CREDITS_EXHAUSTED', needed: 8, available: 3 });
    expect(await studioErrorOf(answer(503, { code: 'WORKER_DOWN', message: 'x' }))).toEqual({ code: 'WORKER_DOWN', needed: undefined, available: undefined });
  });

  test('no answer at all is a network problem', async () => {
    expect(await studioErrorOf(new Error('Network Error'))).toEqual({ code: 'NETWORK' });
    expect(await studioErrorOf(null)).toEqual({ code: 'NETWORK' });
    expect(await studioErrorOf(undefined)).toEqual({ code: 'NETWORK' });
  });

  test('a rate-limit answer without a code is told apart from other failures', async () => {
    expect((await studioErrorOf(answer(429, { message: 'Too many requests.' }))).code).toBe('RATE_LIMITED');
    expect((await studioErrorOf(answer(500, 'oops'))).code).toBe('FAILED');
    expect((await studioErrorOf(answer(502, null))).code).toBe('FAILED');
  });

  test('a failed file download arrives as a Blob and is still understood', async () => {
    const blob = new Blob([JSON.stringify({ code: 'JOB_EXPIRED' })], { type: 'application/json' });
    expect((await studioErrorOf(answer(410, blob))).code).toBe('JOB_EXPIRED');
    expect((await studioErrorOf(answer(500, new Blob(['not json'])))).code).toBe('FAILED');
  });

  test('numbers and codes of the wrong type are ignored', async () => {
    expect(await studioErrorOf(answer(429, { code: 42, needed: '8', available: null }))).toEqual({ code: 'RATE_LIMITED', needed: undefined, available: undefined });
  });
});
