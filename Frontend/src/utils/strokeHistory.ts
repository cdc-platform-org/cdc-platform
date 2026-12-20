// Brush / eraser history of the portrait tab's stencil touch-up (components/tools/cncDxf/StencilEditor.tsx): every
// step is the whole stroke list, so undo / redo / "back to the AI stencil" are plain swaps and the reset is undoable.
// Pure, no runtime imports (`node --test` runs src/utils/__tests__/strokeHistory.test.ts).

/** Same shape as services/cncDesignService.ts CncStroke: flat x,y pairs in the picture's pixels. */
export interface Stroke { points: number[]; width: number; erase: boolean }

export interface StrokeHistory { strokes: readonly Stroke[]; past: ReadonlyArray<readonly Stroke[]>; future: ReadonlyArray<readonly Stroke[]> }

const MAX_STEPS = 60;

export const strokeHistory = (strokes: readonly Stroke[] = []): StrokeHistory => ({ strokes, past: [], future: [] });

function step(h: StrokeHistory, strokes: readonly Stroke[]): StrokeHistory {
  return { strokes, past: [...h.past, h.strokes].slice(-MAX_STEPS), future: [] };
}

export const addStroke = (h: StrokeHistory, stroke: Stroke): StrokeHistory => step(h, [...h.strokes, stroke]);

/** Back to the untouched AI stencil; one Undo brings the strokes back. */
export const clearStrokes = (h: StrokeHistory): StrokeHistory => (h.strokes.length ? step(h, []) : h);

export function undoStroke(h: StrokeHistory): StrokeHistory {
  if (!h.past.length) return h;
  return { strokes: h.past[h.past.length - 1], past: h.past.slice(0, -1), future: [h.strokes, ...h.future] };
}

export function redoStroke(h: StrokeHistory): StrokeHistory {
  if (!h.future.length) return h;
  return { strokes: h.future[0], past: [...h.past, h.strokes], future: h.future.slice(1) };
}

/** Same strokes (by identity, in order): applying them again would change nothing. */
export const sameStrokes = (a: readonly Stroke[], b: readonly Stroke[]) => a.length === b.length && a.every((s, i) => s === b[i]);
