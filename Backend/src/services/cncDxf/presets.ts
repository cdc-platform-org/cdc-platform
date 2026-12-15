/**
 * Photo to CNC DXF: the four material presets.
 * Exports: CncPreset, PRESET_IDS, CamMode, PresetProfile, presetProfile.
 *
 *  mode STENCIL   every ink shape is cut through (CUT layer); islands inside a ring get bridges so they do not drop out.
 *  mode ENGRAVE   ink is engraved (ENGRAVE layer, closed outlines to fill) and one outer contour is cut (CUT layer).
 * `minBridgeMm` is the narrowest bridge the material survives: 3 mm plywood snaps on a thinner tab, so through-cut wood
 * never gets less than 2.5 mm whatever the form asks (the bridge is in real millimetres, so it holds at any width).
 * `minFeatureMm` is the narrowest shape the machine can make (laser kerf ~0.15 mm, plasma kerf ~1.5 mm, a V-bit's
 * flat tip); smaller shapes are dropped. The defaults are a starting point the user can change in the form.
 * Speed / power guidance is user-facing text and lives with the translations (Frontend cncDxf.json, presetGuide*).
 */
import type { CutShape } from './types';

export type CncPreset = 'WOOD_CUT' | 'LEATHER_ACRYLIC' | 'METAL_PLASMA' | 'CNC_VCARVE';
export type CamMode = 'STENCIL' | 'ENGRAVE';

export const PRESET_IDS: readonly CncPreset[] = ['WOOD_CUT', 'LEATHER_ACRYLIC', 'METAL_PLASMA', 'CNC_VCARVE'];

export interface PresetProfile {
  mode: CamMode;
  minFeatureMm: number;
  minBridgeMm: number;
  defaults: { detail: number; smoothing: number; bridgeMm: number; cutShape: CutShape; offsetMm: number; minSpeckleMm2: number; toleranceMm: number };
}

const PROFILES: Record<CncPreset, PresetProfile> = {
  // Plywood / MDF on a CO2 laser: fine detail, sturdy 2.5 mm+ bridges (everything is cut through), a tight RDP tolerance.
  WOOD_CUT: { mode: 'STENCIL', minFeatureMm: 0.6, minBridgeMm: 2.5, defaults: { detail: 6, smoothing: 4, bridgeMm: 2.8, cutShape: 'NONE', offsetMm: 3, minSpeckleMm2: 0.3, toleranceMm: 0.05 } },
  // Leather / acrylic: engrave the portrait, cut one clean outer contour.
  LEATHER_ACRYLIC: { mode: 'ENGRAVE', minFeatureMm: 0.5, minBridgeMm: 0.6, defaults: { detail: 6, smoothing: 4, bridgeMm: 1.2, cutShape: 'RECT', offsetMm: 3, minSpeckleMm2: 0.3, toleranceMm: 0.04 } },
  // Plasma: wide kerf, so bold shapes, wide bridges and a fine-particle filter; long smooth segments keep the torch steady.
  METAL_PLASMA: { mode: 'STENCIL', minFeatureMm: 2.5, minBridgeMm: 2.5, defaults: { detail: 4, smoothing: 6, bridgeMm: 3, cutShape: 'NONE', offsetMm: 6, minSpeckleMm2: 4, toleranceMm: 0.15 } },
  // CNC router V-carve: the closed outlines are V-carved, the outer contour profiled; the bit cannot follow tiny shapes.
  CNC_VCARVE: { mode: 'ENGRAVE', minFeatureMm: 1, minBridgeMm: 0.6, defaults: { detail: 5, smoothing: 5, bridgeMm: 1.2, cutShape: 'RECT', offsetMm: 6, minSpeckleMm2: 1.5, toleranceMm: 0.08 } },
};

export function presetProfile(preset: CncPreset): PresetProfile {
  return PROFILES[preset];
}
