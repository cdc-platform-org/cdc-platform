/**
 * Quick mix presets of the Pro Stem mixer: one tap decides which stems are heard. A preset only sets mute / solo
 * (volumes and pans stay as the user left them), and a stem the song does not have is simply skipped.
 * Not here: the rows' UI (StemMixerPanel.tsx) or the audible-gain maths (types.ts).
 */
import { TRACK_KEYS, type MixState, type TrackKey } from './types';

export const PRESET_IDS = ['cleanMinus', 'minusBacking', 'rhythm', 'orchestral', 'acapella'] as const;
export type PresetId = (typeof PRESET_IDS)[number];

/** Which stems each preset keeps (everything else is muted). "everything but" presets list the stems they remove. */
const PRESET_KEEPS: Record<PresetId, (key: TrackKey) => boolean> = {
  // "Clean minus": the whole backing, no voices at all.
  cleanMinus: (key) => key !== 'leadVocals' && key !== 'backingVocals',
  // "Minus with backing vocals": only the lead voice is removed, so the singer can sing over the choir.
  minusBacking: (key) => key !== 'leadVocals',
  // "Rhythm section / style base": drums, bass, guitar and keys.
  rhythm: (key) => key === 'drums' || key === 'bass' || key === 'guitar' || key === 'keys',
  // "Orchestral / solo parts": strings and wind / brass.
  orchestral: (key) => key === 'strings' || key === 'wind',
  // "A cappella": voices only.
  acapella: (key) => key === 'leadVocals' || key === 'backingVocals',
};

/** The mix after applying a preset: kept stems unmuted, the rest muted, no solo left over. Volumes and pans are untouched. */
export function applyPreset(mix: MixState, preset: PresetId, available: readonly TrackKey[]): MixState {
  const next = { ...mix } as MixState;
  for (const key of TRACK_KEYS) {
    const keep = PRESET_KEEPS[preset](key);
    next[key] = { ...mix[key], solo: false, mute: available.includes(key) ? !keep : mix[key].mute };
  }
  return next;
}

/** The preset the current mute / solo state equals, or null when the user has moved on from all of them. */
export function detectPreset(mix: MixState, available: readonly TrackKey[]): PresetId | null {
  if (available.length === 0) return null;
  const anySolo = available.some((key) => mix[key].solo);
  if (anySolo) return null;
  for (const preset of PRESET_IDS) {
    const matches = available.every((key) => mix[key].mute === !PRESET_KEEPS[preset](key));
    if (matches) return preset;
  }
  return null;
}

/** Presets that would leave nothing to hear for this song (an a cappella of a song without vocal stems), so the UI disables them. */
export function presetIsEmpty(preset: PresetId, available: readonly TrackKey[]): boolean {
  return !available.some((key) => PRESET_KEEPS[preset](key));
}
