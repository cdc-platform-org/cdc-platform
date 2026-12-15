/**
 * The small part of opentype.js 1.3 the CNC studio uses (fonts.ts, textLayout.ts). Declared here because
 * @types/opentype.js pulls in the DOM library, which breaks the Node Buffer typings of the whole backend.
 */
declare module 'opentype.js' {
  namespace opentype {
    type PathCommand =
      | { type: 'M' | 'L'; x: number; y: number }
      | { type: 'Q'; x1: number; y1: number; x: number; y: number }
      | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
      | { type: 'Z' };
    interface Path { commands: PathCommand[] }
    interface Glyph {
      advanceWidth?: number;
      getPath(x: number, y: number, fontSize: number): Path;
    }
    interface Font {
      unitsPerEm: number;
      ascender: number;
      descender: number;
      charToGlyph(char: string): Glyph;
      charToGlyphIndex(char: string): number;
      getKerningValue(left: Glyph, right: Glyph): number;
    }
    function loadSync(path: string): Font;
  }
  export = opentype;
}
