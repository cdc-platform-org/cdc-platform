/**
 * Smart EQ presets. The numbers are starting points chosen by ear-rules (shelf / presence / mud cut) and meant to be
 * tuned by listening; the band layout lives in types.ts (EQ_BAND_FREQS). Not here: the filter graph (graph.ts).
 */
import type { EqPresetId, EqSettings } from './types';

export const EQ_PRESETS: Record<EqPresetId, EqSettings> = {
  flat: { bands: [0, 0, 0, 0, 0], lowCut: false, preset: 'flat' },
  // "light bass": a gentle low shelf.
  lightBass: { bands: [3, 0, 0, 0, 0], lowCut: false, preset: 'lightBass' },
  // "deep bass": a strong low shelf, a little mud taken out so it stays clean.
  deepBass: { bands: [7, -1, 0, 0, 0], lowCut: false, preset: 'deepBass' },
  // "clean vocal": rumble out, mud cut at 300 Hz, presence at 3.5 kHz, air above 10 kHz.
  cleanVocal: { bands: [0, -2, 0, 2.5, 2], lowCut: true, preset: 'cleanVocal' },
};

export const EQ_PRESET_ORDER: EqPresetId[] = ['flat', 'lightBass', 'deepBass', 'cleanVocal'];

export function applyPreset(id: EqPresetId): EqSettings {
  const p = EQ_PRESETS[id];
  return { bands: [...p.bands] as EqSettings['bands'], lowCut: p.lowCut, preset: id };
}
