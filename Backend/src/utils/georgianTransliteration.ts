/**
 * Georgian -> Latin transliteration for names printed on the English certificate when the student has no English
 * name in the profile. Passport-style variant of the national romanization system (2002) without apostrophes:
 * ა a, ბ b, გ g, დ d, ე e, ვ v, ზ z, თ t, ი i, კ k, ლ l, მ m, ნ n, ო o, პ p, ჟ zh, რ r, ს s, ტ t, უ u, ფ p, ქ k,
 * ღ gh, ყ q, შ sh, ჩ ch, ც ts, ძ dz, წ ts, ჭ ch, ხ kh, ჯ j, ჰ h.
 * Exports: transliterateGeorgian, sanitizeEnglishName. The Frontend keeps a copy of the same table
 * (Frontend/src/utils/georgianTransliteration.ts) for the pre-download preview: keep both in step.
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

const ENGLISH_NAME = /^[A-Za-z][A-Za-z '’.-]{0,78}$/;

/** A student-supplied English name for the certificate: trimmed, Latin letters/space/hyphen/apostrophe/dot only, or null. */
export function sanitizeEnglishName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.replace(/\s+/g, ' ').trim();
  return ENGLISH_NAME.test(name) ? name : null;
}
