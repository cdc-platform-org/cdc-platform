/** Outline bundled fonts so Georgian copy renders identically on Windows and the Linux container. */
import fs from 'fs';
import fontkit from '@pdf-lib/fontkit';

const fonts = new Map<string, ReturnType<typeof fontkit.create>>();
function font(script: 'georgian' | 'latin') {
  if (!fonts.has(script)) fonts.set(script, fontkit.create(fs.readFileSync(require.resolve(
    `@fontsource/noto-sans-georgian/files/noto-sans-georgian-${script}-400-normal.woff`))));
  return fonts.get(script)!;
}

export function outlinedText(text: string, x: number, baseline: number, size: number, width: number, color: string): string {
  let advance = 0;
  const paths = [...text].map(character => {
    const face = font(/\p{Script=Georgian}/u.test(character) ? 'georgian' : 'latin');
    const glyph = face.glyphForCodePoint(character.codePointAt(0)!);
    const unit = 1000 / face.unitsPerEm;
    const path = `<path transform="translate(${advance} 0) scale(${unit})" d="${glyph.path.toSVG()}"/>`;
    advance += glyph.advanceWidth * unit;
    return path;
  }).join('');
  const scale = Math.min(size / 1000, width / Math.max(advance, 1));
  return `<g fill="${color}" transform="translate(${x} ${baseline}) scale(${scale} ${-scale})">${paths}</g>`;
}
