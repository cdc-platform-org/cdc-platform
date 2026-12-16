/**
 * Georgian dative case ("მიცემითი") of a person's name, for "ეს წიგნი ეკუთვნის ანდრიას".
 * Rule of thumb: a vowel-ending name takes -ს (ანდრია → ანდრიას, ნინო → ნინოს); a nominative -ი is dropped before -ს
 * (ნიკოლოზი → ნიკოლოზს) except in a few names whose -ი belongs to the stem (გიორგი → გიორგის); a consonant-ending name
 * takes -ს (მარიამ → მარიამს). A Latin-script name gets a hyphenated -ს (Andrea → Andrea-ს), the Georgian convention.
 * Only the LAST word is inflected ("ნიკა ბერიძე" → "ნიკა ბერიძეს"). Mirror of Frontend/src/components/tools/childrensBook/georgianDative.ts —
 * keep the two in step (same tests).
 * Exports: georgianDative.
 */
const KEEP_I = new Set(['გიორგი', 'გოგი', 'გიგი', 'რეზი', 'ზაზი', 'ბაჩი', 'დათო', 'ლადო']);
const GEORGIAN = /[\u10A0-\u10FF]/;

export function georgianDative(fullName: string): string {
  const name = fullName.replace(/\s+/g, ' ').trim();
  if (!name) return '';
  const parts = name.split(' ');
  const last = parts[parts.length - 1];
  let inflected: string;
  if (!GEORGIAN.test(last)) {
    inflected = /[\p{L}\p{N}]$/u.test(last) ? `${last}-ს` : last;
  } else if (/ს$/.test(last)) {
    inflected = last; // already dative (the parent typed it that way)
  } else if (/ი$/.test(last) && !KEEP_I.has(last)) {
    inflected = `${last.slice(0, -1)}ს`;
  } else {
    inflected = `${last}ს`;
  }
  return [...parts.slice(0, -1), inflected].join(' ');
}
