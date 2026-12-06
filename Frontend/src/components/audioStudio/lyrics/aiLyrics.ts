/**
 * Auto-sync with AI, the pure parts: what to do with the transcript (words with times) the server sends back, which language
 * choices the picker offers, and the few error codes the panel has a message for. No network, no audio, no React: the browser side
 * of the request is aiAudio.ts and hooks/useKaraoke.ts, so this file is unit-tested in Node.
 * The matching itself (pasted text against the transcript) is align.ts.
 */
import { alignPasted, linesFromTranscript, type TimedWord } from './align';
import { splitLines, toPlainText, wordCount, type Lyrics } from './model';

/** The song's language as the speech service wants it (a BCP-47 tag); `native` is its name in its own language. `auto` lets the service decide. */
export const LYRIC_LANGUAGES = [
  { key: 'auto', locale: null, native: null },
  { key: 'ka', locale: 'ka-GE', native: 'ქართული' },
  { key: 'en', locale: 'en-US', native: 'English' },
  { key: 'de', locale: 'de-DE', native: 'Deutsch' },
  { key: 'es', locale: 'es-ES', native: 'Español' },
  { key: 'fr', locale: 'fr-FR', native: 'Français' },
  { key: 'uk', locale: 'uk-UA', native: 'Українська' },
  { key: 'tr', locale: 'tr-TR', native: 'Türkçe' },
  { key: 'hy', locale: 'hy-AM', native: 'Հայերեն' },
  { key: 'az', locale: 'az-AZ', native: 'Azərbaycanca' },
] as const;
export type LyricLanguage = (typeof LYRIC_LANGUAGES)[number]['key'];

/** Most people sing in the language of their screen; they can change it. */
export function defaultLanguage(uiLanguage: string | undefined): LyricLanguage {
  const base = (uiLanguage ?? '').toLowerCase().split('-')[0];
  return LYRIC_LANGUAGES.find((language) => language.key === base)?.key ?? 'auto';
}

export function localeOf(language: LyricLanguage): string | null {
  return LYRIC_LANGUAGES.find((entry) => entry.key === language)?.locale ?? null;
}

export const AI_LYRICS_ERRORS = [
  'NO_AUDIO', 'TOO_LONG', 'NO_SPEECH', 'LOW_MATCH', 'TOO_LARGE', 'CREDITS_EXHAUSTED', 'PROVIDER_FAILED', 'RATE_LIMITED',
  'AI_UNAVAILABLE', 'INVALID_AUDIO', 'NETWORK', 'FAILED',
] as const;
export type AiLyricsError = (typeof AI_LYRICS_ERRORS)[number];

/** The server's answer code as one of ours; anything else is a plain FAILED. */
export function asLyricsError(code: string): AiLyricsError {
  return (AI_LYRICS_ERRORS as readonly string[]).includes(code) ? (code as AiLyricsError) : 'FAILED';
}

export type TranscriptOutcome =
  | { ok: true; lyrics: Lyrics; text: string; mode: 'aligned' | 'transcribed'; matched: number; total: number }
  | { ok: false; error: AiLyricsError };

/**
 * What the transcript does to the lyrics box. With text pasted, its words get the transcript's times (the text is kept exactly
 * as the user wrote it). With none, the recognised words become the lyrics (the speech service's spelling, to be checked by ear).
 * `songEnd` is the length of the ORIGINAL song, because the times are on its timeline.
 */
export function applyTranscript(pastedText: string, words: TimedWord[], songEnd: number): TranscriptOutcome {
  if (words.length === 0) return { ok: false, error: 'NO_SPEECH' };
  if (splitLines(pastedText).length > 0) {
    const aligned = alignPasted(pastedText, words, songEnd);
    if (!aligned.ok) return { ok: false, error: aligned.reason === 'TOO_LARGE' ? 'TOO_LARGE' : aligned.reason === 'EMPTY' ? 'NO_SPEECH' : 'LOW_MATCH' };
    return { ok: true, lyrics: aligned.lyrics, text: pastedText, mode: 'aligned', matched: aligned.matched, total: wordCount(aligned.lyrics) };
  }
  const lyrics = linesFromTranscript(words);
  if (lyrics.lines.length === 0) return { ok: false, error: 'NO_SPEECH' };
  return { ok: true, lyrics, text: toPlainText(lyrics), mode: 'transcribed', matched: wordCount(lyrics), total: wordCount(lyrics) };
}
