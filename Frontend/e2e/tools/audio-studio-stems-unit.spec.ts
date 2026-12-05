/**
 * Pure logic of the stem mixer, run in Node (no browser): who is audible under Solo / Mute, what each quick-mix preset keeps,
 * and how stem file names are matched to tracks. The browser behaviour is in audio-studio-stems.spec.ts.
 */
import { expect, test } from '@playwright/test';
import { PRESET_IDS, applyPreset, detectPreset, presetIsEmpty } from '../../src/components/audioStudio/stems/presets';
import { assignFiles, guessTrackKey, songNameOf } from '../../src/components/audioStudio/stems/stemNames';
import { GAIN_MAX, STEM_KEYS, defaultMix, effectiveGain, isAudible, isHarmonic, type MixState, type TrackKey } from '../../src/components/audioStudio/stems/types';

const ALL: TrackKey[] = [...STEM_KEYS];
const audible = (mix: MixState, available: TrackKey[] = ALL) => available.filter((key) => isAudible(mix, key, available));

test.describe('solo / mute / gain', () => {
  test('everything is audible by default; mute removes one stem', () => {
    const mix = defaultMix();
    expect(audible(mix)).toEqual(ALL);
    mix.drums.mute = true;
    expect(audible(mix)).not.toContain('drums');
    expect(effectiveGain(mix, 'drums', ALL)).toBe(0);
  });

  test('solo plays only the soloed stems; mute still wins over solo', () => {
    const mix = defaultMix();
    mix.bass.solo = true;
    mix.keys.solo = true;
    expect(audible(mix)).toEqual(['bass', 'keys']);
    mix.keys.mute = true;
    expect(audible(mix)).toEqual(['bass']);
  });

  test('a solo on a stem the song does not have is ignored', () => {
    const mix = defaultMix();
    mix.strings.solo = true; // not in the song
    expect(audible(mix, ['drums', 'bass'])).toEqual(['drums', 'bass']);
  });

  test('volume is clamped to the gain range', () => {
    const mix = defaultMix();
    mix.bass.volume = 9;
    expect(effectiveGain(mix, 'bass', ALL)).toBe(GAIN_MAX);
    mix.bass.volume = -1;
    expect(effectiveGain(mix, 'bass', ALL)).toBe(0);
  });

  test('only drums are not harmonic', () => {
    expect(STEM_KEYS.filter((key) => !isHarmonic(key))).toEqual(['drums']);
    expect(isHarmonic('other')).toBe(true);
  });
});

test.describe('quick-mix presets', () => {
  const keptBy = (preset: (typeof PRESET_IDS)[number], available: TrackKey[] = [...ALL, 'other']) => audible(applyPreset(defaultMix(), preset, available), available);

  test('clean backing track: everything but both vocal stems', () => {
    expect(keptBy('cleanMinus')).toEqual(['drums', 'bass', 'guitar', 'keys', 'strings', 'wind', 'other']);
  });
  test('backing track with backing vocals: only the lead vocal is removed', () => {
    expect(keptBy('minusBacking')).toEqual(['backingVocals', 'drums', 'bass', 'guitar', 'keys', 'strings', 'wind', 'other']);
  });
  test('rhythm section: drums, bass, guitar and keys', () => {
    expect(keptBy('rhythm')).toEqual(['drums', 'bass', 'guitar', 'keys']);
  });
  test('orchestral: strings and wind / brass', () => {
    expect(keptBy('orchestral')).toEqual(['strings', 'wind']);
  });
  test('a cappella: vocals only', () => {
    expect(keptBy('acapella')).toEqual(['leadVocals', 'backingVocals']);
  });

  test('a preset keeps volume and pan, clears solos, and skips stems the song lacks', () => {
    const mix = defaultMix();
    mix.bass.volume = 0.4;
    mix.bass.pan = -0.5;
    mix.drums.solo = true;
    const available: TrackKey[] = ['drums', 'bass'];
    const next = applyPreset(mix, 'cleanMinus', available);
    expect(next.bass.volume).toBe(0.4);
    expect(next.bass.pan).toBe(-0.5);
    expect(next.drums.solo).toBe(false);
    expect(next.guitar.mute).toBe(false); // not in the song: untouched
  });

  test('detectPreset recognises an applied preset and nothing after a manual change', () => {
    const available = [...ALL];
    for (const id of PRESET_IDS) expect(detectPreset(applyPreset(defaultMix(), id, available), available)).toBe(id);
    const mix = applyPreset(defaultMix(), 'rhythm', available);
    mix.keys.mute = true;
    expect(detectPreset(mix, available)).toBeNull();
    mix.keys.mute = false;
    mix.bass.solo = true;
    expect(detectPreset(mix, available)).toBeNull();
  });

  test('presets with nothing to play for this song are reported empty', () => {
    expect(presetIsEmpty('acapella', ['drums', 'bass'])).toBe(true);
    expect(presetIsEmpty('rhythm', ['drums', 'bass'])).toBe(false);
    expect(presetIsEmpty('orchestral', ['drums'])).toBe(true);
  });
});

test.describe('stem file names', () => {
  const cases: Array<[string, TrackKey | null]> = [
    ['Song (Drums).wav', 'drums'],
    ['Song - Bass.mp3', 'bass'],
    ['02_Vocals.flac', 'leadVocals'],
    ['song_lead_vocal.wav', 'leadVocals'],
    ['Song (Backing Vocals).wav', 'backingVocals'],
    ['Song (BGV).wav', 'backingVocals'],
    ['piano.wav', 'keys'],
    ['Song (Keyboard).wav', 'keys'],
    ['Song (Acoustic Guitar).wav', 'guitar'],
    ['violin section.wav', 'strings'],
    ['Song (Brass).wav', 'wind'],
    ['Song (Other).wav', 'other'],
    ['Song (Instrumental).wav', 'other'],
    ['Beat It - Bass.wav', 'bass'],
    ['Untitled 3.wav', null],
  ];
  for (const [name, key] of cases) {
    test(`"${name}" -> ${key ?? 'no guess'}`, () => { expect(guessTrackKey(name)).toBe(key); });
  }

  test('two files guessed as the same track: the second one is left for the user', () => {
    expect(assignFiles(['a (Drums).wav', 'b (Drums).wav', 'c (Bass).wav'])).toEqual(['drums', null, 'bass']);
  });

  test('the song name drops the track part', () => {
    expect(songNameOf('My Song (Drums).wav')).toBe('My Song');
    expect(songNameOf('My Song - Bass.mp3')).toBe('My Song');
    expect(songNameOf('drums.wav')).toBe('drums');
  });
});
