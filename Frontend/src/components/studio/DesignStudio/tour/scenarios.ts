/**
 * Aia guided-tour scenarios for the Design Studio: plain local data, so the
 * coachmarks cost nothing per click (no AI call). Each step points at one
 * element and says how it advances:
 *   next   - only the "Next step" button
 *   click  - the learner clicks the highlighted tool (or presses "Next step")
 *   canvas - the learner works on the canvas (first pointer press advances)
 * Editor targets are CSS selectors inside the editor iframe (miniPaint for
 * photo, SVG-Edit for vector, see editorBridge.ts); the first visible match
 * wins. Shell targets are `data-tour` ids on the React top bar (index.tsx).
 * Step texts live in tourStrings.ts under the same scenario/step ids.
 */
import type { StudioMode } from '../editorBridge';

export type TourTarget =
  | { kind: 'none' }
  | { kind: 'editor'; selectors: string[] }
  | { kind: 'shell'; id: string };

export type TourAdvance = 'next' | 'click' | 'canvas';

export interface TourStep {
  id: string;
  target: TourTarget;
  advance: TourAdvance;
}

const NONE: TourTarget = { kind: 'none' };
const ed = (...selectors: string[]): TourTarget => ({ kind: 'editor', selectors });
const shell = (id: string): TourTarget => ({ kind: 'shell', id });

const PHOTO_CANVAS = ed('#canvas_minipaint', '#main_wrapper');
const VECTOR_CANVAS = ed('#svgcanvas', '#workarea');

/** Photo (raster, Photoshop-style) basics: layers, brush, colour, pen, text, export. */
const PHOTO: TourStep[] = [
  { id: 'intro', target: NONE, advance: 'next' },
  { id: 'layers', target: ed('#layers_base'), advance: 'next' },
  { id: 'brush', target: ed('#brush'), advance: 'click' },
  { id: 'color', target: ed('#toggle_colors', '.colors.block'), advance: 'next' },
  { id: 'paint', target: PHOTO_CANVAS, advance: 'canvas' },
  { id: 'pen', target: ed('#cdc_pen'), advance: 'click' },
  { id: 'penPoints', target: PHOTO_CANVAS, advance: 'canvas' },
  { id: 'text', target: ed('#text'), advance: 'click' },
  { id: 'textPlace', target: PHOTO_CANVAS, advance: 'canvas' },
  { id: 'export', target: shell('export'), advance: 'next' },
];

/** Vector (Illustrator-style) basics, logo-shaped: shape, fill, pen, text, layers, export. */
const VECTOR: TourStep[] = [
  { id: 'intro', target: NONE, advance: 'next' },
  { id: 'rect', target: ed('#tools_rect', '#tool_rect'), advance: 'click' },
  { id: 'drawShape', target: VECTOR_CANVAS, advance: 'canvas' },
  { id: 'fill', target: ed('#fill_color'), advance: 'next' },
  { id: 'pen', target: ed('#tool_path'), advance: 'click' },
  { id: 'penPoint', target: VECTOR_CANVAS, advance: 'canvas' },
  { id: 'penClose', target: VECTOR_CANVAS, advance: 'next' },
  { id: 'text', target: ed('#tool_text'), advance: 'click' },
  { id: 'textPlace', target: VECTOR_CANVAS, advance: 'canvas' },
  { id: 'layers', target: ed('#layerpanel', '#sidepanels'), advance: 'next' },
  { id: 'export', target: shell('export'), advance: 'next' },
];

export const TOUR_SCENARIOS: Record<StudioMode, TourStep[]> = { photo: PHOTO, vector: VECTOR };
