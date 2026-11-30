/**
 * Photo to CNC DXF: ASCII DXF writer (AutoCAD R2000 / AC1015, millimetres) with LWPOLYLINE contours.
 * Exports: toDxf.
 * One LWPOLYLINE per path on its layer (LAYER_CUT red, LAYER_ENGRAVE blue); closed paths carry flag 1.
 * Opens in LightBurn, RDWorks (import) and AutoCAD. Coordinates are written with 4 decimals.
 */
import { LAYER_CUT, LAYER_ENGRAVE, type VectorDrawing } from './types';
import { drawingExtents } from './geometry';

const LAYERS = [
  { name: '0', color: 7 },
  { name: LAYER_CUT, color: 1 },
  { name: LAYER_ENGRAVE, color: 5 },
];

export function toDxf(drawing: VectorDrawing): string {
  let handle = 0x20;
  const next = () => (handle++).toString(16).toUpperCase();
  const lines: string[] = [];
  const g = (code: number, value: string | number) => { lines.push(String(code), String(value)); };

  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1015');
  g(9, '$HANDSEED'); g(5, 'FFFFF');
  g(9, '$INSUNITS'); g(70, 4); // millimetres
  g(9, '$MEASUREMENT'); g(70, 1);
  const ext = drawingExtents(drawing.paths, drawing.widthMm, drawing.heightMm);
  g(9, '$EXTMIN'); g(10, ext.minX.toFixed(4)); g(20, ext.minY.toFixed(4)); g(30, 0);
  g(9, '$EXTMAX'); g(10, ext.maxX.toFixed(4)); g(20, ext.maxY.toFixed(4)); g(30, 0);
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(5, '5'); g(330, 0); g(100, 'AcDbSymbolTable'); g(70, 1);
  g(0, 'LTYPE'); g(5, '14'); g(330, '5'); g(100, 'AcDbSymbolTableRecord'); g(100, 'AcDbLinetypeTableRecord');
  g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, 0);
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(5, '2'); g(330, 0); g(100, 'AcDbSymbolTable'); g(70, LAYERS.length);
  for (const layer of LAYERS) {
    g(0, 'LAYER'); g(5, next()); g(330, '2'); g(100, 'AcDbSymbolTableRecord'); g(100, 'AcDbLayerTableRecord');
    g(2, layer.name); g(70, 0); g(62, layer.color); g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const path of drawing.paths) {
    if (path.points.length < 2) continue;
    g(0, 'LWPOLYLINE'); g(5, next()); g(100, 'AcDbEntity'); g(8, path.layer);
    g(100, 'AcDbPolyline'); g(90, path.points.length); g(70, path.closed ? 1 : 0);
    for (const [x, y] of path.points) { g(10, x.toFixed(4)); g(20, y.toFixed(4)); }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return `${lines.join('\r\n')}\r\n`;
}
