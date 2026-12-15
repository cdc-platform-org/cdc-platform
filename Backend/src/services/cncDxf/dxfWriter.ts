/**
 * Photo to CNC DXF: ASCII DXF writers, millimetres, drawing anchored at (0,0).
 * Exports: DxfVersion, toDxf.
 *
 *  R12   (AC1009)  POLYLINE / VERTEX / SEQEND, no handles. The most widely read flavour: RDWorks, older LightBurn,
 *                  ArtCAM, VCarve / Aspire, plasma controllers.
 *  R2000 (AC1015)  LWPOLYLINE with the full table / block-record / objects skeleton AutoCAD and Fusion 360 expect
 *                  (owner handles, *Model_Space, root dictionary), plus 24-bit true colour on layers and entities.
 * Layers: CUT (red, ACI 1 / #FF0000) and ENGRAVE (blue, ACI 5 / #0000FF) for filled
 * areas, ENGRAVE_LINE (cyan, ACI 4 / #00FFFF) for single-pass centre lines. Coordinates are written with 4 decimals.
 */
import { LAYER_COLORS, LAYER_CUT, LAYER_ENGRAVE, LAYER_ENGRAVE_LINE, type VectorDrawing } from './types';

export type DxfVersion = 'R12' | 'R2000';

type Emit = (code: number, value: string | number) => void;

function writer(): { lines: string[]; g: Emit } {
  const lines: string[] = [];
  return { lines, g: (code, value) => { lines.push(String(code), String(value)); } };
}

const f = (v: number) => v.toFixed(4);
const ALL_LAYERS = [
  { name: '0', aci: 7, rgb: null as number | null },
  { name: LAYER_CUT, aci: LAYER_COLORS.CUT.aci, rgb: LAYER_COLORS.CUT.rgb },
  { name: LAYER_ENGRAVE, aci: LAYER_COLORS.ENGRAVE.aci, rgb: LAYER_COLORS.ENGRAVE.rgb },
  { name: LAYER_ENGRAVE_LINE, aci: LAYER_COLORS.ENGRAVE_LINE.aci, rgb: LAYER_COLORS.ENGRAVE_LINE.rgb },
];
/** ENGRAVE_LINE is declared only when the drawing has centre lines, so older drawings keep byte-identical files. */
const layersOf = (drawing: VectorDrawing) => ALL_LAYERS.filter((l) => l.name !== LAYER_ENGRAVE_LINE || drawing.paths.some((p) => p.layer === LAYER_ENGRAVE_LINE));

function header(g: Emit, version: string, drawing: VectorDrawing, extra: (g: Emit) => void): void {
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, version);
  g(9, '$INSBASE'); g(10, f(0)); g(20, f(0)); g(30, f(0));
  g(9, '$EXTMIN'); g(10, f(0)); g(20, f(0)); g(30, f(0));
  g(9, '$EXTMAX'); g(10, f(drawing.widthMm)); g(20, f(drawing.heightMm)); g(30, f(0));
  g(9, '$LIMMIN'); g(10, f(0)); g(20, f(0));
  g(9, '$LIMMAX'); g(10, f(drawing.widthMm)); g(20, f(drawing.heightMm));
  extra(g);
  g(0, 'ENDSEC');
}

function toDxfR12(drawing: VectorDrawing): string {
  const { lines, g } = writer();
  header(g, 'AC1009', drawing, (h) => { h(9, '$MEASUREMENT'); h(70, 1); });
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, 1);
  g(0, 'LTYPE'); g(2, 'CONTINUOUS'); g(70, 0); g(3, 'Solid line'); g(72, 65); g(73, 0); g(40, f(0));
  g(0, 'ENDTAB');
  const LAYERS = layersOf(drawing);
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, LAYERS.length);
  for (const layer of LAYERS) { g(0, 'LAYER'); g(2, layer.name); g(70, 0); g(62, layer.aci); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'BLOCKS'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const path of drawing.paths) {
    if (path.points.length < 2) continue;
    const aci = LAYER_COLORS[path.layer].aci;
    g(0, 'POLYLINE'); g(8, path.layer); g(62, aci); g(66, 1); g(10, f(0)); g(20, f(0)); g(30, f(0)); g(70, path.closed ? 1 : 0);
    for (const [x, y] of path.points) { g(0, 'VERTEX'); g(8, path.layer); g(62, aci); g(10, f(x)); g(20, f(y)); g(30, f(0)); }
    g(0, 'SEQEND'); g(8, path.layer);
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * R2000 with every table AutoCAD validates on open. Handles are allocated as we go; $HANDSEED (written last into
 * the header) is above every used handle.
 */
function toDxfR2000(drawing: VectorDrawing): string {
  let next = 0x100;
  const h = () => (next++).toString(16).toUpperCase();
  const body = writer();
  const g = body.g;
  const ROOT_DICT = 'C';
  const GROUP_DICT = 'D';
  const MODEL_BR = h();
  const PAPER_BR = h();

  const table = (name: string, count: number, records: (owner: string) => void, subclass = 'AcDbSymbolTable') => {
    const own = h();
    g(0, 'TABLE'); g(2, name); g(5, own); g(330, 0); g(100, subclass); g(70, count);
    if (name === 'DIMSTYLE') g(100, 'AcDbDimStyleTable');
    records(own);
    g(0, 'ENDTAB');
  };
  const record = (type: string, owner: string, subclass: string, handle = h(), handleCode = 5) => {
    g(0, type); g(handleCode, handle); g(330, owner); g(100, 'AcDbSymbolTableRecord'); g(100, subclass);
  };

  g(0, 'SECTION'); g(2, 'CLASSES'); g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  table('VPORT', 1, (own) => {
    record('VPORT', own, 'AcDbViewportTableRecord');
    g(2, '*ACTIVE'); g(70, 0); g(10, f(0)); g(20, f(0)); g(11, f(1)); g(21, f(1));
    g(12, f(drawing.widthMm / 2)); g(22, f(drawing.heightMm / 2)); g(40, f(Math.max(drawing.heightMm, drawing.widthMm) * 1.1)); g(41, f(1.5));
  });
  table('LTYPE', 3, (own) => {
    for (const name of ['ByBlock', 'ByLayer', 'Continuous']) {
      record('LTYPE', own, 'AcDbLinetypeTableRecord');
      g(2, name); g(70, 0); g(3, name === 'Continuous' ? 'Solid line' : ''); g(72, 65); g(73, 0); g(40, f(0));
    }
  });
  const LAYERS = layersOf(drawing);
  table('LAYER', LAYERS.length, (own) => {
    for (const layer of LAYERS) {
      record('LAYER', own, 'AcDbLayerTableRecord');
      g(2, layer.name); g(70, 0); g(62, layer.aci); if (layer.rgb !== null) g(420, layer.rgb); g(6, 'Continuous'); g(370, -3);
    }
  });
  table('STYLE', 1, (own) => {
    record('STYLE', own, 'AcDbTextStyleTableRecord');
    g(2, 'Standard'); g(70, 0); g(40, f(0)); g(41, f(1)); g(50, f(0)); g(71, 0); g(42, f(2.5)); g(3, 'txt'); g(4, '');
  });
  table('VIEW', 0, () => undefined);
  table('UCS', 0, () => undefined);
  table('APPID', 1, (own) => { record('APPID', own, 'AcDbRegAppTableRecord'); g(2, 'ACAD'); g(70, 0); });
  table('DIMSTYLE', 1, (own) => { record('DIMSTYLE', own, 'AcDbDimStyleTableRecord', h(), 105); g(2, 'Standard'); g(70, 0); });
  table('BLOCK_RECORD', 2, (own) => {
    record('BLOCK_RECORD', own, 'AcDbBlockTableRecord', MODEL_BR); g(2, '*Model_Space');
    record('BLOCK_RECORD', own, 'AcDbBlockTableRecord', PAPER_BR); g(2, '*Paper_Space');
  });
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'BLOCKS');
  for (const [name, owner] of [['*Model_Space', MODEL_BR], ['*Paper_Space', PAPER_BR]] as const) {
    g(0, 'BLOCK'); g(5, h()); g(330, owner); g(100, 'AcDbEntity'); if (name === '*Paper_Space') g(67, 1); g(8, '0'); g(100, 'AcDbBlockBegin');
    g(2, name); g(70, 0); g(10, f(0)); g(20, f(0)); g(30, f(0)); g(3, name); g(1, '');
    g(0, 'ENDBLK'); g(5, h()); g(330, owner); g(100, 'AcDbEntity'); if (name === '*Paper_Space') g(67, 1); g(8, '0'); g(100, 'AcDbBlockEnd');
  }
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const path of drawing.paths) {
    if (path.points.length < 2) continue;
    const color = LAYER_COLORS[path.layer];
    g(0, 'LWPOLYLINE'); g(5, h()); g(330, MODEL_BR); g(100, 'AcDbEntity'); g(8, path.layer); g(62, color.aci); g(420, color.rgb);
    g(100, 'AcDbPolyline'); g(90, path.points.length); g(70, path.closed ? 1 : 0); g(43, f(0));
    for (const [x, y] of path.points) { g(10, f(x)); g(20, f(y)); }
  }
  g(0, 'ENDSEC');

  g(0, 'SECTION'); g(2, 'OBJECTS');
  g(0, 'DICTIONARY'); g(5, ROOT_DICT); g(330, 0); g(100, 'AcDbDictionary'); g(281, 1); g(3, 'ACAD_GROUP'); g(350, GROUP_DICT);
  g(0, 'DICTIONARY'); g(5, GROUP_DICT); g(330, ROOT_DICT); g(100, 'AcDbDictionary'); g(281, 1);
  g(0, 'ENDSEC');
  g(0, 'EOF');

  const head = writer();
  header(head.g, 'AC1015', drawing, (hg) => {
    hg(9, '$HANDSEED'); hg(5, (next + 1).toString(16).toUpperCase());
    hg(9, '$INSUNITS'); hg(70, 4); // millimetres
    hg(9, '$MEASUREMENT'); hg(70, 1);
  });
  return `${[...head.lines, ...body.lines].join('\r\n')}\r\n`;
}

export function toDxf(drawing: VectorDrawing, options: { version?: DxfVersion } = {}): string {
  return options.version === 'R12' ? toDxfR12(drawing) : toDxfR2000(drawing);
}
