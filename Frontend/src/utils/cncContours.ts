// Photo to CNC DXF: the contour model behind the clean-up editor of the Pre-Flight preview
// (components/tools/cncDxf/ContourEditor.tsx + useContourEditor.ts). Pure functions with no runtime imports, so
// `node --test` runs them (src/utils/__tests__/cncContours.test.ts).
//  buildContourModel        splits the API's per-layer path data (Backend svgWriter.toLayerGeometry: absolute M/L/Z,
//                           millimetres, y up) into contours with a box, length, node count and nesting;
//  pickContour / contoursInBox   hit-testing for click and drag-box selection (the outer cut can be locked);
//  expandDeletion           what has to go along with a contour so an even-odd fill stays right;
//  edit* (history)          delete / undo / redo / reset as immutable steps (reset is undoable too);
//  editedGeometry / editedStats / editedExtents / exportDrawing   what the preview, the statistics and the files show.
// The DXF / SVG writers for an edited drawing: ./cncDxfWriter.ts; the browser glue (JPG, file names): services/cncEditedFiles.ts.

export type Pt = [number, number];
export type ContourLayer = 'CUT' | 'ENGRAVE' | 'ENGRAVE_LINE';

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

/** The subset of the API's layer geometry (services/cncDxfService.ts CncGeometry) the model needs. */
export interface GeometryInput { widthMm: number; heightMm: number; cut: string; engrave: string; engraveLine?: string }

export interface Contour {
  /** `<layer>:<index within that layer>`: stable for one geometry, which is all an edit history lives on. */
  id: string;
  layer: ContourLayer;
  closed: boolean;
  points: Pt[];
  /** The subpath exactly as the server wrote it, so an unedited layer is rebuilt byte for byte. */
  d: string;
  box: Box;
  /** Like Backend layout.layerStats: a closed contour counts its closing segment. */
  lengthMm: number;
  /** Innermost closed contour of the same layer around this one (closed contours only). */
  parent: string | null;
  /** Nesting depth in its layer: even = a filled shape, odd = a hole (even-odd fill, as laser software fills). */
  depth: number;
  /** The outer cut: a closed CUT contour at depth 0 that encloses other contours (silhouette, plate, oval). */
  border: boolean;
}

export interface ContourModel {
  widthMm: number;
  heightMm: number;
  contours: Contour[];
  byId: ReadonlyMap<string, Contour>;
  children: ReadonlyMap<string, readonly string[]>;
}

const NUMBER = /-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;

/** Our path data is absolute M/L/Z with x y pairs, so every number pair is a node. */
export function parsePathData(d: string): Array<{ d: string; closed: boolean; points: Pt[] }> {
  const out: Array<{ d: string; closed: boolean; points: Pt[] }> = [];
  // Split in front of every M and keep the text as it is: joined again, the parts give the original string.
  for (const part of d.split(/(?=M)/)) {
    const numbers = (part.match(NUMBER) ?? []).map(Number);
    const points: Pt[] = [];
    for (let i = 0; i + 1 < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]]);
    if (points.length > 0) out.push({ d: part, closed: /Z\s*$/i.test(part), points });
  }
  return out;
}

export function boxOf(points: readonly Pt[]): Box {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const [x, y] of points) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  return { minX, minY, maxX, maxY };
}

function unionBox(contours: readonly Contour[]): Box {
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const c of contours) {
    box.minX = Math.min(box.minX, c.box.minX); box.minY = Math.min(box.minY, c.box.minY);
    box.maxX = Math.max(box.maxX, c.box.maxX); box.maxY = Math.max(box.maxY, c.box.maxY);
  }
  return box;
}

function lengthOf(points: readonly Pt[], closed: boolean): number {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) sum += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  if (closed && points.length > 1) sum += Math.hypot(points[0][0] - points[points.length - 1][0], points[0][1] - points[points.length - 1][1]);
  return sum;
}

const area = (b: Box) => (b.maxX - b.minX) * (b.maxY - b.minY);
const within = (inner: Box, outer: Box) => inner.minX >= outer.minX && inner.maxX <= outer.maxX && inner.minY >= outer.minY && inner.maxY <= outer.maxY;

/** Same ray test as Backend cncDxf/geometry.ts pointInPolygon. */
export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function distanceToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function distanceToContour(p: Pt, c: Contour): number {
  const pts = c.points;
  if (pts.length === 1) return Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]);
  let best = Infinity;
  for (let i = 1; i < pts.length; i += 1) best = Math.min(best, distanceToSegment(p, pts[i - 1], pts[i]));
  if (c.closed) best = Math.min(best, distanceToSegment(p, pts[pts.length - 1], pts[0]));
  return best;
}

export function buildContourModel(geometry: GeometryInput): ContourModel {
  const contours: Contour[] = [];
  const layers: Array<[ContourLayer, string | undefined]> = [['CUT', geometry.cut], ['ENGRAVE', geometry.engrave], ['ENGRAVE_LINE', geometry.engraveLine]];
  for (const [layer, d] of layers) {
    parsePathData(d ?? '').forEach((p, index) => {
      contours.push({ id: `${layer}:${index}`, layer, closed: p.closed, points: p.points, d: p.d, box: boxOf(p.points), lengthMm: lengthOf(p.points, p.closed), parent: null, depth: 0, border: false });
    });
  }
  const byId = new Map(contours.map((c) => [c.id, c]));

  // Nesting per layer: smallest box first, so the first closed contour around a loop is its innermost parent.
  // A hole's box is strictly smaller than its shape's, so an equal box is never a parent (duplicates stay apart).
  const closed = contours.filter((c) => c.closed && c.points.length >= 3).sort((a, b) => area(a.box) - area(b.box));
  for (let i = 0; i < closed.length; i += 1) {
    const c = closed[i];
    for (let j = i + 1; j < closed.length; j += 1) {
      const p = closed[j];
      if (p.layer !== c.layer || area(p.box) <= area(c.box) || !within(c.box, p.box)) continue;
      if (pointInPolygon(c.points[0], p.points)) { c.parent = p.id; break; }
    }
  }
  const children = new Map<string, string[]>();
  // Parents have bigger boxes, so walking from the biggest down sets every parent's depth first.
  for (let i = closed.length - 1; i >= 0; i -= 1) {
    const c = closed[i];
    if (!c.parent) continue;
    c.depth = byId.get(c.parent)!.depth + 1;
    const list = children.get(c.parent) ?? [];
    list.push(c.id);
    children.set(c.parent, list);
  }

  // The outer cut: a top-level closed CUT loop with something inside it (a cut hole, or engraving of the other layers).
  const others = contours.filter((c) => c.layer !== 'CUT');
  for (const c of closed) {
    if (c.layer !== 'CUT' || c.depth !== 0) continue;
    c.border = (children.get(c.id)?.length ?? 0) > 0 || others.some((o) => within(o.box, c.box) && pointInPolygon(o.points[0], c.points));
  }
  return { widthMm: geometry.widthMm, heightMm: geometry.heightMm, contours, byId, children };
}

export interface PickOptions {
  /** How far from a line a click still hits it (a few screen pixels, converted to mm by the caller). */
  toleranceMm: number;
  /** The outer cut is protected: it is never picked, and `lockedHit` says the click landed on it. */
  lockBorder: boolean;
  /** Contours already deleted: no longer on screen, so never picked. */
  skip?: ReadonlySet<string>;
}

/**
 * Click selection: the nearest line within the tolerance, else the smallest closed contour around the point
 * (a click inside a speck picks the speck, not the face around it).
 */
export function pickContour(model: ContourModel, x: number, y: number, options: PickOptions): { id: string | null; lockedHit: boolean } {
  const p: Pt = [x, y];
  const tol = options.toleranceMm;
  const locked = (c: Contour) => options.lockBorder && c.border;
  const candidates = options.skip?.size ? model.contours.filter((c) => !options.skip!.has(c.id)) : model.contours;
  let lockedHit = false;
  let line: { c: Contour; dist: number } | null = null;
  for (const c of candidates) {
    if (x < c.box.minX - tol || x > c.box.maxX + tol || y < c.box.minY - tol || y > c.box.maxY + tol) continue;
    const dist = distanceToContour(p, c);
    if (dist > tol) continue;
    if (locked(c)) { lockedHit = true; continue; }
    if (!line || dist < line.dist) line = { c, dist };
  }
  if (line) return { id: line.c.id, lockedHit: false };
  let shape: Contour | null = null;
  for (const c of candidates) {
    if (!c.closed || x < c.box.minX || x > c.box.maxX || y < c.box.minY || y > c.box.maxY) continue;
    if (shape && area(c.box) >= area(shape.box)) continue;
    if (!pointInPolygon(p, c.points)) continue;
    if (locked(c)) { lockedHit = true; continue; }
    shape = c;
  }
  return shape ? { id: shape.id, lockedHit: false } : { id: null, lockedHit };
}

/** Drag-box selection: every contour lying entirely inside the box (like a CAD window selection). */
export function contoursInBox(model: ContourModel, box: Box, lockBorder: boolean, skip?: ReadonlySet<string>): string[] {
  return model.contours.filter((c) => within(c.box, box) && !(lockBorder && c.border) && !skip?.has(c.id)).map((c) => c.id);
}

/**
 * What a deletion really removes, so the even-odd fill of what stays is still right:
 *  a filled shape (even depth) takes its own holes along (a hole left alone would turn into a new filled blob);
 *  a hole (odd depth) is filled in, so everything inside it goes too (it would otherwise flip from shape to hole).
 * Islands inside a deleted shape's holes stay: they keep their parity and remain filled.
 */
export function expandDeletion(model: ContourModel, ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  const addDescendants = (id: string) => {
    for (const child of model.children.get(id) ?? []) { out.add(child); addDescendants(child); }
  };
  for (const id of ids) {
    const c = model.byId.get(id);
    if (!c) continue;
    out.add(id);
    if (!c.closed) continue;
    if (c.depth % 2 === 0) for (const child of model.children.get(id) ?? []) out.add(child);
    else addDescendants(id);
  }
  return out;
}

// ---- Edit history: every step is a whole "deleted" set, so undo / redo / reset are plain swaps. ----

export interface EditState {
  deleted: ReadonlySet<string>;
  past: ReadonlyArray<ReadonlySet<string>>;
  future: ReadonlyArray<ReadonlySet<string>>;
}

export const EMPTY_EDITS: EditState = { deleted: new Set(), past: [], future: [] };
const MAX_STEPS = 100;

export function editDelete(state: EditState, ids: Iterable<string>): EditState {
  const next = new Set(state.deleted);
  for (const id of ids) next.add(id);
  if (next.size === state.deleted.size) return state;
  return { deleted: next, past: [...state.past, state.deleted].slice(-MAX_STEPS), future: [] };
}

export function editUndo(state: EditState): EditState {
  if (state.past.length === 0) return state;
  return { deleted: state.past[state.past.length - 1], past: state.past.slice(0, -1), future: [state.deleted, ...state.future] };
}

export function editRedo(state: EditState): EditState {
  if (state.future.length === 0) return state;
  return { deleted: state.future[0], past: [...state.past, state.deleted], future: state.future.slice(1) };
}

/** Back to every generated contour; one Undo brings the edits back. */
export function editReset(state: EditState): EditState {
  if (state.deleted.size === 0) return state;
  return { deleted: new Set(), past: [...state.past, state.deleted].slice(-MAX_STEPS), future: [] };
}

// ---- What the preview, the statistics and the files show after the edits ----

const kept = (model: ContourModel, deleted: ReadonlySet<string>) => model.contours.filter((c) => !deleted.has(c.id));

/** Layer path data without the deleted contours, in the same frame as before (the preview does not jump). */
export function editedGeometry(model: ContourModel, deleted: ReadonlySet<string>): Required<GeometryInput> {
  const layer = (name: ContourLayer) => model.contours.filter((c) => c.layer === name && !deleted.has(c.id)).map((c) => c.d).join('');
  return { widthMm: model.widthMm, heightMm: model.heightMm, cut: layer('CUT'), engrave: layer('ENGRAVE'), engraveLine: layer('ENGRAVE_LINE') };
}

export interface LayerStatsLike { paths: number; nodes: number; lengthMm: number }
/** The subset of the API's CncStats (services/cncDxfService.ts) an edit changes. */
export interface StatsLike {
  contours: number;
  points: number;
  cutLengthMm: number;
  engraveLengthMm: number;
  layers: { CUT: LayerStatsLike; ENGRAVE: LayerStatsLike; ENGRAVE_LINE?: LayerStatsLike };
}

/**
 * Statistics of what is left, counted like Backend layout.buildDrawing (lengths rounded per layer; the engrave
 * length is ENGRAVE + ENGRAVE_LINE). The cleanup counters of the trace (raw nodes, specks, bridges) stay as they were.
 * No deletions = the server's own numbers, untouched.
 */
export function editedStats<S extends StatsLike>(model: ContourModel, deleted: ReadonlySet<string>, base: S): S {
  if (deleted.size === 0) return base;
  const sums: Record<ContourLayer, { paths: number; nodes: number; length: number }> = {
    CUT: { paths: 0, nodes: 0, length: 0 }, ENGRAVE: { paths: 0, nodes: 0, length: 0 }, ENGRAVE_LINE: { paths: 0, nodes: 0, length: 0 },
  };
  const left = kept(model, deleted);
  for (const c of left) {
    const s = sums[c.layer];
    s.paths += 1;
    s.nodes += c.points.length;
    s.length += c.lengthMm;
  }
  const layer = (name: ContourLayer): LayerStatsLike => ({ paths: sums[name].paths, nodes: sums[name].nodes, lengthMm: Math.round(sums[name].length) });
  const layers = { ...base.layers, CUT: layer('CUT'), ENGRAVE: layer('ENGRAVE'), ENGRAVE_LINE: layer('ENGRAVE_LINE') };
  return {
    ...base,
    contours: left.length,
    points: layers.CUT.nodes + layers.ENGRAVE.nodes + layers.ENGRAVE_LINE.nodes,
    cutLengthMm: layers.CUT.lengthMm,
    engraveLengthMm: layers.ENGRAVE.lengthMm + layers.ENGRAVE_LINE.lengthMm,
    layers,
  };
}

const round4 = (v: number) => Math.round(v * 10000) / 10000;

/**
 * The file's frame after the edits. The server's frame is the picture rectangle joined with the paths
 * (Backend optimize.mirrorAndAnchor), so only a side the paths reached can move: deleting a stray speck out at the
 * edge shrinks the file to what is left; a speck inside the picture changes nothing. Every contour deleted = the old frame.
 */
export function editedExtents(model: ContourModel, deleted: ReadonlySet<string>): Box & { widthMm: number; heightMm: number } {
  const frame = { minX: 0, minY: 0, maxX: model.widthMm, maxY: model.heightMm };
  const left = kept(model, deleted);
  if (deleted.size === 0 || left.length === 0 || left.length === model.contours.length) return { ...frame, widthMm: model.widthMm, heightMm: model.heightMm };
  const all = unionBox(model.contours);
  const box = unionBox(left);
  // Geometry is written with 3 decimals and the frame with 4: a side within 2 µm of the paths is the paths' side.
  const EPS = 0.002;
  const minX = all.minX <= frame.minX + EPS ? Math.max(frame.minX, box.minX) : frame.minX;
  const minY = all.minY <= frame.minY + EPS ? Math.max(frame.minY, box.minY) : frame.minY;
  const maxX = all.maxX >= frame.maxX - EPS ? Math.min(frame.maxX, box.maxX) : frame.maxX;
  const maxY = all.maxY >= frame.maxY - EPS ? Math.min(frame.maxY, box.maxY) : frame.maxY;
  return { minX, minY, maxX, maxY, widthMm: round4(maxX - minX), heightMm: round4(maxY - minY) };
}

export interface ExportPath { layer: ContourLayer; closed: boolean; points: Pt[] }
export interface ExportDrawing { widthMm: number; heightMm: number; paths: ExportPath[] }

/** Machine order like the server's drawing: engraving first, the cut last, so the part never drops out before it is engraved. */
const EXPORT_ORDER: readonly ContourLayer[] = ['ENGRAVE', 'ENGRAVE_LINE', 'CUT'];

/** The edited drawing for the file writers: what is left, moved so the lower-left corner of the new frame is (0,0). */
export function exportDrawing(model: ContourModel, deleted: ReadonlySet<string>): ExportDrawing {
  const ext = editedExtents(model, deleted);
  const left = kept(model, deleted);
  const paths = EXPORT_ORDER.flatMap((layer) => left.filter((c) => c.layer === layer).map((c) => ({
    layer,
    closed: c.closed,
    points: c.points.map(([x, y]) => [round4(x - ext.minX), round4(y - ext.minY)] as Pt),
  })));
  return { widthMm: ext.widthMm, heightMm: ext.heightMm, paths };
}
