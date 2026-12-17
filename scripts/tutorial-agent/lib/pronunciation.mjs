// What the voice says, as opposed to what the subtitles show. Narration lines stay as written (subtitles and screen text keep "AIA");
// only the text sent to the speech engine is rewritten, because every engine spells "AIA" out letter by letter ("ei-ai-ei").
// The brand is spoken the way CLAUDE.md names the AI teacher: ka აია, hy Այա, uk Айя, other Latin-script languages Aia; English voices
// read "Aya" (a familiar name) more naturally than "Aia". A tool config can add its own words: "pronounce": { "ka": { "X": "Y" }, "*": {...} }.

const BRAND = { ka: 'აია', hy: 'Այա', uk: 'Айя', en: 'Aya' };
// In Georgian, Armenian and Ukrainian a case ending is written after a hyphen ("AIA-ს"); spoken it is one word ("აიას").
const JOINS_SUFFIX = new Set(['ka', 'hy', 'uk']);

export function spokenText(text, lang, extra = {}) {
  const name = BRAND[lang] ?? 'Aia';
  const pattern = JOINS_SUFFIX.has(lang) ? /\bAIA(?![A-Za-z0-9])(?:-(?=\p{L}))?/gu : /\bAIA(?![A-Za-z0-9])/g;
  let out = text.replace(pattern, name);
  for (const [from, to] of Object.entries({ ...(extra['*'] ?? {}), ...(extra[lang] ?? {}) })) {
    if (from && typeof to === 'string') out = out.split(from).join(to);
  }
  return out;
}
