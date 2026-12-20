// Run: node --test src/utils/__tests__/cncContours.test.ts (from Frontend/; Node >= 22.18 strips TS types).
// The contour model of the Pre-Flight clean-up editor (../cncContours.ts): parsing the API's layer path data, nesting
// and the protected outer cut, click / drag-box selection, what a deletion takes along, undo / redo / reset, and the
// statistics and file frame after the edits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildContourModel, contoursInBox, editDelete, editedExtents, editedGeometry, editedStats, editRedo, editReset, editUndo,
  EMPTY_EDITS, expandDeletion, parsePathData, pickContour,
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
} from '../cncContours.ts';

/** An axis-aligned square loop as the server writes it (3 decimals, absolute M/L/Z). */
const sq = (x0: number, y0: number, x1: number, y1: number) => `M${x0.toFixed(3)} ${y0.toFixed(3)}L${x1.toFixed(3)} ${y0.toFixed(3)}L${x1.toFixed(3)} ${y1.toFixed(3)}L${x0.toFixed(3)} ${y1.toFixed(3)}Z`;

// A 100 x 100 portrait: the silhouette cut, an engraved face (shape > hole > island), a stray speck, one centre line.
const geometry = {
  widthMm: 100,
  heightMm: 100,
  cut: sq(0, 0, 100, 100),
  engrave: sq(10, 10, 60, 60) + sq(20, 20, 50, 50) + sq(30, 30, 40, 40) + sq(80, 80, 82, 82),
  engraveLine: 'M70.000 10.000L90.000 10.000',
};
const model = buildContourModel(geometry);
const pick = (x: number, y: number, lockBorder = true, skip?: Set<string>) => pickContour(model, x, y, { toleranceMm: 0.5, lockBorder, skip });

test('path data splits into contours whose text joins back to the original', () => {
  const parts = parsePathData(geometry.engrave);
  assert.equal(parts.length, 4);
  assert.equal(parts.map((p: { d: string }) => p.d).join(''), geometry.engrave);
  assert.deepEqual(parts[3].points, [[80, 80], [82, 80], [82, 82], [80, 82]]);
  const line = parsePathData(geometry.engraveLine)[0];
  assert.equal(line.closed, false);
  assert.deepEqual(parsePathData(''), []);
});

test('nesting gives shape / hole / island depths, and the silhouette around the engraving is the protected outer cut', () => {
  const depth = (id: string) => model.byId.get(id)!.depth;
  assert.deepEqual(['ENGRAVE:0', 'ENGRAVE:1', 'ENGRAVE:2', 'ENGRAVE:3'].map(depth), [0, 1, 2, 0]);
  assert.equal(model.byId.get('ENGRAVE:2')!.parent, 'ENGRAVE:1');
  assert.deepEqual(model.children.get('ENGRAVE:0'), ['ENGRAVE:1']);
  assert.equal(model.byId.get('CUT:0')!.border, true);
  assert.equal(model.byId.get('ENGRAVE:0')!.border, false); // only CUT loops are the outer cut
  // Lengths like the server's layer statistics: a closed loop counts its closing side.
  assert.equal(model.byId.get('ENGRAVE:3')!.lengthMm, 8);
  assert.equal(model.byId.get('ENGRAVE_LINE:0')!.lengthMm, 20);
});

test('a lone CUT loop with nothing inside (a stray cut speck) is not protected', () => {
  const stencil = buildContourModel({ widthMm: 50, heightMm: 50, cut: sq(0, 0, 40, 40) + sq(30, 5, 35, 10) + sq(45, 45, 46, 46), engrave: '' });
  assert.equal(stencil.byId.get('CUT:0')!.border, true); // has a cut hole inside
  assert.equal(stencil.byId.get('CUT:2')!.border, false);
});

test('a click picks the line it is on, else the smallest closed contour around it', () => {
  assert.deepEqual(pick(81, 81), { id: 'ENGRAVE:3', lockedHit: false }); // inside the speck
  assert.deepEqual(pick(80, 10.3), { id: 'ENGRAVE_LINE:0', lockedHit: false }); // on the centre line
  assert.deepEqual(pick(35, 35), { id: 'ENGRAVE:2', lockedHit: false }); // the island, not the face around it
  assert.deepEqual(pick(25, 25), { id: 'ENGRAVE:1', lockedHit: false }); // inside the hole
  assert.deepEqual(pick(10.2, 30), { id: 'ENGRAVE:0', lockedHit: false }); // on the face's edge
});

test('the locked outer cut is never picked; unlocked it is', () => {
  assert.deepEqual(pick(95, 50), { id: null, lockedHit: true }); // inside only the silhouette
  assert.deepEqual(pick(100, 50), { id: null, lockedHit: true }); // on its line
  assert.deepEqual(pick(95, 50, false), { id: 'CUT:0', lockedHit: false });
  assert.deepEqual(pick(-20, -20), { id: null, lockedHit: false }); // outside everything
});

test('deleted contours are no longer picked or box-selected', () => {
  const gone = new Set(['ENGRAVE:3']);
  assert.deepEqual(pick(81, 81, true, gone), { id: null, lockedHit: true }); // only the silhouette is left there
  assert.deepEqual(contoursInBox(model, { minX: 75, minY: 75, maxX: 85, maxY: 85 }, true, gone), []);
});

test('a drag box selects only what lies entirely inside it, never the locked outer cut', () => {
  assert.deepEqual(contoursInBox(model, { minX: 65, minY: 5, maxX: 95, maxY: 95 }, true), ['ENGRAVE:3', 'ENGRAVE_LINE:0']);
  assert.deepEqual(contoursInBox(model, { minX: -1, minY: -1, maxX: 101, maxY: 101 }, true).includes('CUT:0'), false);
  assert.deepEqual(contoursInBox(model, { minX: -1, minY: -1, maxX: 101, maxY: 101 }, false).includes('CUT:0'), true);
});

test('deleting a shape takes its holes but keeps the islands in them; filling a hole takes everything inside it', () => {
  assert.deepEqual([...expandDeletion(model, ['ENGRAVE:0'])].sort(), ['ENGRAVE:0', 'ENGRAVE:1']);
  assert.deepEqual([...expandDeletion(model, ['ENGRAVE:1'])].sort(), ['ENGRAVE:1', 'ENGRAVE:2']);
  assert.deepEqual([...expandDeletion(model, ['ENGRAVE:3', 'ENGRAVE_LINE:0', 'nope'])].sort(), ['ENGRAVE:3', 'ENGRAVE_LINE:0']);
});

test('delete / undo / redo / reset: reset is one more undoable step, and a new delete clears redo', () => {
  const a = editDelete(EMPTY_EDITS, ['ENGRAVE:3']);
  assert.deepEqual([...a.deleted], ['ENGRAVE:3']);
  assert.equal(editDelete(a, ['ENGRAVE:3']), a); // nothing new: the same state, no empty undo step
  const b = editDelete(a, ['ENGRAVE_LINE:0']);
  const undone = editUndo(b);
  assert.deepEqual([...undone.deleted], ['ENGRAVE:3']);
  assert.deepEqual([...editRedo(undone).deleted].sort(), ['ENGRAVE:3', 'ENGRAVE_LINE:0']);
  const reset = editReset(b);
  assert.equal(reset.deleted.size, 0);
  assert.deepEqual([...editUndo(reset).deleted].sort(), ['ENGRAVE:3', 'ENGRAVE_LINE:0']);
  assert.equal(editReset(EMPTY_EDITS), EMPTY_EDITS);
  assert.equal(editUndo(EMPTY_EDITS), EMPTY_EDITS);
  assert.equal(editRedo(EMPTY_EDITS), EMPTY_EDITS);
  assert.equal(editDelete(undone, ['ENGRAVE:0']).future.length, 0);
});

const baseStats = {
  contours: 6, bridges: 0, points: 22, rawPoints: 900, cutLengthMm: 400, engraveLengthMm: 388, specksRemoved: 3, duplicatesRemoved: 1, joinedSegments: 0,
  layers: { CUT: { paths: 1, nodes: 4, lengthMm: 400 }, ENGRAVE: { paths: 4, nodes: 16, lengthMm: 368 }, ENGRAVE_LINE: { paths: 1, nodes: 2, lengthMm: 20 } },
};

test('statistics: untouched without edits, recounted from what is left after a deletion', () => {
  assert.equal(editedStats(model, new Set(), baseStats), baseStats);
  const stats = editedStats(model, new Set(['ENGRAVE:3']), baseStats);
  assert.deepEqual(stats.layers.ENGRAVE, { paths: 3, nodes: 12, lengthMm: 360 });
  assert.deepEqual(stats.layers.CUT, { paths: 1, nodes: 4, lengthMm: 400 });
  assert.equal(stats.engraveLengthMm, 380); // ENGRAVE + ENGRAVE_LINE, like the server
  assert.equal(stats.cutLengthMm, 400);
  assert.equal(stats.points, 18);
  assert.equal(stats.contours, 5);
  assert.equal(stats.rawPoints, 900); // trace counters are kept as they were
  assert.equal(stats.specksRemoved, 3);
  // Undo back to nothing deleted: the server's numbers again.
  const restored = editUndo(editDelete(EMPTY_EDITS, ['ENGRAVE:3']));
  assert.equal(editedStats(model, restored.deleted, baseStats), baseStats);
});

test('geometry after edits: the same text without the deleted contours, in the same frame', () => {
  assert.deepEqual(editedGeometry(model, new Set()), { ...geometry });
  const edited = editedGeometry(model, new Set(['ENGRAVE:3', 'ENGRAVE_LINE:0']));
  assert.equal(edited.engrave, sq(10, 10, 60, 60) + sq(20, 20, 50, 50) + sq(30, 30, 40, 40));
  assert.equal(edited.engraveLine, '');
  assert.equal(edited.cut, geometry.cut);
  assert.equal(edited.widthMm, 100);
});

test('the file frame moves only on a side the deleted paths had reached', () => {
  assert.deepEqual(editedExtents(model, new Set(['ENGRAVE:3'])), { minX: 0, minY: 0, maxX: 100, maxY: 100, widthMm: 100, heightMm: 100 });
  // Silhouette unlocked and deleted: the face and the line are left; every side was the silhouette's, so all move in.
  const ext = editedExtents(model, new Set(['CUT:0']));
  assert.deepEqual(ext, { minX: 10, minY: 10, maxX: 90, maxY: 82, widthMm: 80, heightMm: 72 });
  // A frame wider than the paths (the picture rectangle) keeps that side.
  const wide = buildContourModel({ ...geometry, widthMm: 120 });
  assert.equal(editedExtents(wide, new Set(['CUT:0'])).maxX, 120);
  // Everything deleted: the old frame (nothing to download anyway).
  const all = new Set(model.contours.map((c: { id: string }) => c.id));
  assert.equal(editedExtents(model, all).widthMm, 100);
});
