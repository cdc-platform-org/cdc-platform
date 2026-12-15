/**
 * The chord names the karaoke screen shows: the chord at a moment of the song, spelled for the current key change. Pure; the
 * recognition itself is in engine/chords.ts (the same analysis the stem mixer's chord lane uses).
 */
import { chordAt, chordName, prefersFlats, type ChordAnalysis } from '../engine/chords';
import { transposeKey } from '../engine/units';

export interface ChordLabels {
  now: string | null;
  next: string | null;
}

/** `songTime` is on the original timeline (seconds); `semitones` is the key change applied to the stems. */
export function chordLabelsAt(analysis: ChordAnalysis | null, songTime: number, semitones: number): ChordLabels {
  if (!analysis || analysis.segments.length === 0) return { now: null, next: null };
  const flats = prefersFlats(analysis.key ? transposeKey(analysis.key.key, semitones) : null);
  const name = (root: number, quality: 'maj' | 'min') => chordName(root, quality, semitones, flats);
  const now = chordAt(analysis.segments, songTime);
  const upcoming = analysis.segments.find((s) => s.start > songTime) ?? null;
  return { now: now ? name(now.root, now.quality) : null, next: upcoming ? name(upcoming.root, upcoming.quality) : null };
}
