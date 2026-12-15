// CNC studio font list for the "Text & signs" tab (no imports, so node:test can load it). It mirrors Backend
// services/cncDxf/fonts.ts FONT_IDS (checked by __tests__/cncFonts.test.ts); the same .ttf files are in
// public/fonts/cnc for the live samples in CncFontPicker.tsx.
export const CNC_FONTS = [
  { id: 'serif', file: 'bpg-serif.ttf' },
  { id: 'serif-modern', file: 'bpg-serif-modern.ttf' },
  { id: 'geometric', file: 'bpg-excelsior.ttf' },
  { id: 'sans-bold', file: 'bpg-sans.ttf' },
  { id: 'condensed', file: 'bpg-nino-cond.ttf' },
  { id: 'calligraphic', file: 'bpg-gorda.ttf' },
  { id: 'script', file: 'pacifico.ttf', fallback: 'bpg-gorda.ttf' },
  { id: 'rounded', file: 'bpg-mrgvlovani.ttf' },
  { id: 'mtavruli', file: 'bpg-excelsior-caps.ttf' },
  { id: 'asomtavruli', file: 'noto-serif-georgian-bold.ttf', fallback: 'bpg-serif.ttf' },
  { id: 'typewriter', file: 'bpg-courier-s.ttf' },
  { id: 'single-line', file: 'bpg-nateli.ttf' },
] as const;
export type CncFontId = typeof CNC_FONTS[number]['id'];

/** Mkhedruli -> Asomtavruli (the server does the same before typesetting); used for the font sample. */
export const toAsomtavruli = (text: string) => text.replace(/[ა-ჵ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x30));
