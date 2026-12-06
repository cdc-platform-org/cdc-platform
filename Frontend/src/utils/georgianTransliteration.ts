/**
 * Georgian -> Latin transliteration for the English certificate preview (passport-style national romanization,
 * no apostrophes). Copy of Backend/src/utils/georgianTransliteration.ts: keep both tables in step.
 */
const MAP: Record<string, string> = {
  ა: 'a', ბ: 'b', გ: 'g', დ: 'd', ე: 'e', ვ: 'v', ზ: 'z', თ: 't', ი: 'i', კ: 'k', ლ: 'l', მ: 'm', ნ: 'n', ო: 'o',
  პ: 'p', ჟ: 'zh', რ: 'r', ს: 's', ტ: 't', უ: 'u', ფ: 'p', ქ: 'k', ღ: 'gh', ყ: 'q', შ: 'sh', ჩ: 'ch', ც: 'ts',
  ძ: 'dz', წ: 'ts', ჭ: 'ch', ხ: 'kh', ჯ: 'j', ჰ: 'h',
};

/** Latin version of a Georgian name, each word capitalised ("ია თავდიშვილი" -> "Ia Tavdishvili"). Other characters pass through. */
export function transliterateGeorgian(text: string): string {
  const latin = Array.from(text).map((ch) => MAP[ch] ?? ch).join('');
  return latin.replace(/[^\s-]+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).replace(/\s+/g, ' ').trim();
}

/** Same rule the server applies to the English name field: Latin letters, space, hyphen, apostrophe, dot; 1-79 chars. */
export const isValidEnglishName = (name: string): boolean => /^[A-Za-z][A-Za-z '’.-]{0,78}$/.test(name.trim());
