/**
 * CNC studio: the Single-Line engraving font. No single-stroke font covers Georgian, so the studio draws a thin
 * font's letters and takes their centre line: Zhang-Suen thinning of the ink mask, then the one-pixel skeleton is
 * walked into polylines (spurs shorter than the stroke are dropped). The laser engraves one pass per stroke
 * instead of filling outlines, which is many times faster.
 * Exports: centerlines. Input/output in pixels, y down; layout.ts turns the polylines into ENGRAVE paths.
 */
import type { Mask } from './trace';
import type { Pt } from './types';

/** Zhang-Suen thinning (in place on a copy): ink shrinks to a one-pixel, 8-connected skeleton. */
function thin(mask: Mask): Uint8Array {
  const { width: w, height: h } = mask;
  const img = Uint8Array.from(mask.data);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : img[y * w + x]);
  let changed = true;
  const remove: number[] = [];
  // Each pass peels one pixel off every side; strokes wider than ~2 x 400 px do not occur on our canvases, so the
  // cap only guards against a runaway loop.
  for (let pass = 0; changed && pass < 400; pass += 1) {
    changed = false;
    for (let step = 0; step < 2; step += 1) {
      remove.length = 0;
      for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
        if (!img[y * w + x]) continue;
        // Neighbours P2..P9 clockwise from north.
        const p = [at(x, y - 1), at(x + 1, y - 1), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1), at(x - 1, y + 1), at(x - 1, y), at(x - 1, y - 1)];
        const b = p.reduce((s, v) => s + v, 0);
        if (b < 2 || b > 6) continue;
        let a = 0;
        for (let k = 0; k < 8; k += 1) if (p[k] === 0 && p[(k + 1) % 8] === 1) a += 1;
        if (a !== 1) continue;
        if (step === 0 ? p[0] * p[2] * p[4] !== 0 || p[2] * p[4] * p[6] !== 0 : p[0] * p[2] * p[6] !== 0 || p[0] * p[4] * p[6] !== 0) continue;
        remove.push(y * w + x);
      }
      if (remove.length) { changed = true; for (const i of remove) img[i] = 0; }
    }
  }
  return img;
}

// Clockwise from east; orthogonal steps first when walking, so a stroke follows its staircase, not its corners.
const DIRS: Array<[number, number]> = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const WALK_ORDER = [0, 2, 4, 6, 1, 3, 5, 7];

/**
 * Centre lines of every stroke in `mask`. `minSpurPx` drops short dead-end branches (thinning leaves little hairs
 * at stroke ends and corners); closed strokes (the letter o) come back as rings with the first point repeated.
 * A skeleton pixel is a node (stroke end or junction) when its ring of 8 neighbours does not have exactly two
 * separate runs of ink: counting neighbours instead would make every staircase step a false junction and chop
 * curves into dashes.
 */
export function centerlines(mask: Mask, minSpurPx: number): Pt[][] {
  const { width: w, height: h } = mask;
  const img = thin(mask);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && img[y * w + x] === 1;
  const ring = (i: number) => { const x = i % w; const y = (i - x) / w; return DIRS.map(([dx, dy]) => on(x + dx, y + dy)); };
  const runs = (i: number) => { const r = ring(i); let n = 0; for (let k = 0; k < 8; k += 1) if (r[k] && !r[(k + 1) % 8]) n += 1; return r.every(Boolean) ? 1 : n; };
  const neighbours = (i: number): number[] => {
    const x = i % w; const y = (i - x) / w;
    const out: number[] = [];
    for (const k of WALK_ORDER) { const [dx, dy] = DIRS[k]; if (on(x + dx, y + dy)) out.push((y + dy) * w + x + dx); }
    return out;
  };
  const node = new Uint8Array(w * h); // 1 = stroke end, 2 = junction
  for (let i = 0; i < img.length; i += 1) if (img[i]) { const r = runs(i); if (r !== 2) node[i] = r <= 1 ? 1 : 2; }
  const visited = new Uint8Array(w * h);
  const toPt = (i: number): Pt => { const x = i % w; return [x + 0.5, (i - x) / w + 0.5]; };
  const lines: Array<{ pts: Pt[]; deadEnd: boolean }> = [];

  const walk = (start: number, first: number): number[] => {
    const path = [start, first];
    let prev = start; let cur = first;
    for (let guard = 0; guard < w * h && !node[cur]; guard += 1) {
      visited[cur] = 1;
      const nb = neighbours(cur).filter((v) => v !== prev && (v !== start || path.length > 3));
      const next = nb.find((v) => !node[v] && !visited[v]) ?? nb.find((v) => node[v]);
      if (next === undefined) break;
      path.push(next);
      prev = cur; cur = next;
    }
    return path;
  };

  for (let i = 0; i < img.length; i += 1) {
    if (!node[i]) continue;
    for (const n of neighbours(i)) {
      if (visited[n] || (node[n] && n < i)) continue;
      const path = walk(i, n);
      const last = path[path.length - 1];
      lines.push({ pts: path.map(toPt), deadEnd: node[i] === 1 || node[last] === 1 });
    }
  }
  // What is left are closed strokes with no end or junction.
  for (let i = 0; i < img.length; i += 1) {
    if (!img[i] || node[i] || visited[i]) continue;
    visited[i] = 1;
    const path = [i];
    let prev = -1; let cur = i;
    for (let guard = 0; guard < w * h; guard += 1) {
      const next = neighbours(cur).find((v) => v !== prev && !visited[v]);
      if (next === undefined) break;
      visited[next] = 1; path.push(next); prev = cur; cur = next;
    }
    if (path.length > 3) lines.push({ pts: [...path.map(toPt), toPt(i)], deadEnd: false });
  }
  return lines
    .filter((l) => !(l.deadEnd && l.pts.length < minSpurPx && lines.length > 1))
    .map((l) => smoothOpen(l.pts, 3));
}

/** Light moving average that keeps both end points (they are where strokes meet). */
function smoothOpen(pts: Pt[], passes: number): Pt[] {
  let cur = pts;
  for (let k = 0; k < passes && cur.length > 2; k += 1) {
    cur = cur.map((p, i) => (i === 0 || i === cur.length - 1 ? p : [(cur[i - 1][0] + 2 * p[0] + cur[i + 1][0]) / 4, (cur[i - 1][1] + 2 * p[1] + cur[i + 1][1]) / 4] as Pt));
  }
  return cur;
}
