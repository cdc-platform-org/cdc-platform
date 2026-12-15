/**
 * Sewing pattern studio — splits a full-size sheet into numbered A4 print pages (pure maths, no PDF).
 * Exports: A4, computeTiling, Tile, Tiling, TileOptions.
 *
 * Each page shows a window of the sheet (page minus margins). Neighbouring windows overlap by `overlap` mm so the
 * sheets can be trimmed along the border and taped on the alignment diamonds. Windows that contain no drawing are
 * skipped and the rest are numbered row by row (1, 2, 3 …) — the assembly map shows the skipped cells.
 */
export const A4 = { w: 210, h: 297 };

export interface TileOptions {
  pageW?: number;
  pageH?: number;
  margin?: number;
  overlap?: number;
}

export interface Tile {
  col: number;
  row: number;
  // Window origin on the sheet (mm).
  x0: number;
  y0: number;
  // Page number (1-based, row-major over non-empty tiles) or null when the window holds no drawing.
  number: number | null;
}

export interface Tiling {
  cols: number;
  rows: number;
  winW: number;
  winH: number;
  stepX: number;
  stepY: number;
  margin: number;
  overlap: number;
  pageW: number;
  pageH: number;
  tiles: Tile[];
  pages: Tile[];
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

const count = (total: number, win: number, step: number) => (total <= win ? 1 : Math.ceil((total - win) / step) + 1);

export function boxesIntersect(a: Box, b: Box): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

export function computeTiling(sheetW: number, sheetH: number, boxes: Box[], opts: TileOptions = {}): Tiling {
  const pageW = opts.pageW ?? A4.w;
  const pageH = opts.pageH ?? A4.h;
  const margin = opts.margin ?? 10;
  const overlap = opts.overlap ?? 10;
  const winW = pageW - 2 * margin;
  const winH = pageH - 2 * margin;
  const stepX = winW - overlap;
  const stepY = winH - overlap;
  const cols = count(sheetW, winW, stepX);
  const rows = count(sheetH, winH, stepY);
  const tiles: Tile[] = [];
  let next = 1;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x0 = col * stepX;
      const y0 = row * stepY;
      const win: Box = { minX: x0, minY: y0, maxX: x0 + winW, maxY: y0 + winH };
      const used = boxes.some((b) => boxesIntersect(b, win));
      tiles.push({ col, row, x0, y0, number: used ? next++ : null });
    }
  }
  return { cols, rows, winW, winH, stepX, stepY, margin, overlap, pageW, pageH, tiles, pages: tiles.filter((t) => t.number !== null) };
}
