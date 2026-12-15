/**
 * Request bodies of the CNC studio's "Text & signs" and "Drawing & AI sketch" tabs (routes/cncDxf.ts).
 * The CAM settings shared with the photo tab (preset, mirror, tolerance ...) are validated by
 * services/cncDxf/types.ts normalizeParams; these schemas cover the design itself and its finishing.
 */
import { z } from 'zod';
import { FONT_IDS } from '../services/cncDxf/fonts';

/** Backing plate, keychain ring / cake-topper stick, letter bridges and welding: the same for both tabs. */
const finishing = {
  backingMm: z.union([z.literal(0), z.literal(3), z.literal(5), z.literal(8)]).default(0),
  attachment: z.enum(['NONE', 'RING_TOP', 'RING_LEFT', 'STICK']).default('NONE'),
  bridges: z.boolean().default(true),
  weld: z.boolean().default(true),
};

export const cncTextDesignSchema = z.object({
  text: z.string().max(300).refine((t) => t.trim().length > 0, 'Type some text first.').refine((t) => t.split('\n').length <= 8, 'At most 8 lines.'),
  fontId: z.enum(FONT_IDS),
  sizeMm: z.number().min(4).max(300),
  letterSpacing: z.number().min(-0.3).max(1).default(0),
  lineSpacing: z.number().min(0.7).max(3).default(1.2),
  align: z.enum(['left', 'center', 'right']).default('center'),
  curve: z.number().min(-100).max(100).default(0),
  ...finishing,
});
export type CncTextDesign = z.infer<typeof cncTextDesignSchema>;

/** Points are flat [x0, y0, x1, y1, ...] in the drawing board's own units (y down). */
const stroke = z.object({
  points: z.array(z.number().finite().min(-10_000).max(10_000)).min(2).max(4000).refine((p) => p.length % 2 === 0, 'Points come in x, y pairs.'),
  width: z.number().min(0.5).max(200),
  erase: z.boolean().default(false),
});

export const cncDrawDesignSchema = z.object({
  strokes: z.array(stroke).min(1).max(400).refine((s) => s.reduce((n, k) => n + k.points.length, 0) <= 40_000, 'The drawing has too many points.'),
  /** Width of the finished drawing in mm (the height follows). */
  widthMm: z.number().min(20).max(600),
  /** 0 = as drawn .. 10 = very smooth lines (hand-shake removal). */
  smoothing: z.number().int().min(0).max(10).default(5),
  ...finishing,
});
export type CncDrawDesign = z.infer<typeof cncDrawDesignSchema>;

export const cncSketchPromptSchema = z.object({
  prompt: z.string().trim().min(3).max(300),
});
