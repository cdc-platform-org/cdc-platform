import { printMeasurement } from './measurements';

type Language = 'en' | 'ka';
const number = String.raw`\d{1,6}(?:\.\d{1,6})?`;
const axes = `${number}[ \\t]*[×x][ \\t]*${number}`;
const inchUnit = String.raw`(?:inches|inch|in|დიუმი|["″])(?![\p{L}\p{N}_])`;
const cmUnit = String.raw`(?:cm|სმ)(?![\p{L}\p{N}_])`;
const inches = `${axes}[ \\t]*${inchUnit}`;
const cm = `${axes}[ \\t]*${cmUnit}`;

// Recognise common paired spellings before looking for a lone inch measurement.
function followedBy(size: string): string {
  return `[ \\t]*(?:\\([ \\t]*${size}[ \\t]*\\)|\\[[ \\t]*${size}[ \\t]*\\]|[,/=≈][ \\t]*${size})`;
}
const measurements = new RegExp([
  String.raw`https?://\S+`,
  String.raw`(?<![\p{L}\p{N}_./+,\-])` + '(?:' + [
    inches + followedBy(cm),
    cm + followedBy(inches),
    `(?<width>${number})[ \\t]*[×x][ \\t]*(?<height>${number})[ \\t]*(?<unit>${inchUnit})`,
  ].join('|') + ')',
].join('|'), 'giu');

/** Pair explicit two-axis inch sizes in customer copy. A channel limit may omit a
 * whole size but must never separate its width, height or centimetre equivalent. */
export function pairedPrintCopy(text: string, limit = Infinity, language?: Language): string {
  let result = '';
  let cursor = 0;
  for (const match of text.matchAll(measurements)) {
    const start = match.index!;
    result += text.slice(cursor, start);
    if (result.length >= limit) return result.slice(0, limit);
    cursor = start + match[0].length;
    let term = match[0];
    if (match.groups?.unit) {
      const { width, height, unit } = match.groups;
      // Avoid a suffix of a 3D measurement and prepositional "in the box".
      const thirdAxis = /\d[ \t]*[×x][ \t]*$/i.test(text.slice(0, start));
      const preposition = /^in$/i.test(unit) && /^[ \t]+(?:the|a|an|this|that|our|my|stock|total)\b/i.test(text.slice(cursor));
      if (!thirdAxis && !preposition) {
        term = printMeasurement(language ?? (unit === 'დიუმი' ? 'ka' : 'en'), Number(width), Number(height));
      }
    }
    if (result.length + term.length > limit) return result.trimEnd();
    result += term;
  }
  return (result + text.slice(cursor)).slice(0, limit);
}
