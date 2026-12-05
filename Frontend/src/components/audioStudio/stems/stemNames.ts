/**
 * Guesses which mixer track a stem file belongs to from its file name ("My Song (Vocals).wav", "drums.mp3",
 * "02_Bass.flac"), so a folder of exported stems from Demucs, Ultimate Vocal Remover or a DAW lands in the right rows.
 * The user can always change the assignment; this only saves the typing. Pure function, unit-tested in Node.
 */
import type { TrackKey } from './types';

/** Checked in order: the first matching pattern wins, so "backing vocals" is tried before "vocals". */
const PATTERNS: Array<[TrackKey, RegExp]> = [
  ['backingVocals', /(back(ing)?[\s_.-]*(vocal|vox|voice|choir|chorus)|(bv|bgv)\b|harmon(y|ies)|choir|chorus)/i],
  ['leadVocals', /(lead[\s_.-]*(vocal|vox|voice)|vocal|vocals|vox|voice|singer|acapella|a[\s_.-]?cappella)/i],
  ['drums', /(drum|percussion|perc\b|kick|snare|hi[\s_.-]?hat|cymbal)/i],
  ['bass', /(bass|bassline)/i],
  ['guitar', /(guitar|gtr|acoustic|electric[\s_.-]*gt)/i],
  ['keys', /(piano|keys|keyboard|synth|organ|rhodes)/i],
  ['strings', /(string|violin|viola|cello|orchestr|fiddle)/i],
  ['wind', /(wind|brass|horn|sax|trumpet|trombone|flute|clarinet|oboe)/i],
  ['other', /(other|rest|remaining|instrumental|accomp|music)/i],
];

/** The words that name the part usually sit in brackets or after the last dash ("Song - Vocals", "Song (Drums)"), so they are tried before the whole name: a song called "Beat It" must not become drums. */
function candidates(name: string): string[] {
  const parts: string[] = [];
  for (const match of name.matchAll(/[([]([^)\]]+)[)\]]/g)) parts.push(match[1]);
  const dash = name.split(/\s[-–—]\s|_-_/);
  if (dash.length > 1) parts.push(dash[dash.length - 1]);
  parts.push(name);
  return parts;
}

export function guessTrackKey(fileName: string): TrackKey | null {
  const name = fileName.replace(/\.[^.]+$/, '');
  for (const candidate of candidates(name)) {
    for (const [key, pattern] of PATTERNS) {
      if (pattern.test(candidate)) return key;
    }
  }
  return null;
}

/** Assigns each file a distinct track: a second file guessed as the same track gets the next free one (or none). */
export function assignFiles(names: string[]): Array<TrackKey | null> {
  const taken = new Set<TrackKey>();
  return names.map((name) => {
    const guess = guessTrackKey(name);
    if (guess && !taken.has(guess)) {
      taken.add(guess);
      return guess;
    }
    return null;
  });
}

/** "My Song (Drums).wav" / "My Song - Bass.mp3" -> "My Song": the project name used for exported file names. */
export function songNameOf(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/\s*[([][^)\]]*[)\]]\s*$/, '').replace(/\s[-–—]\s[^-–—]*$/, '').trim();
  return base || 'stems';
}
