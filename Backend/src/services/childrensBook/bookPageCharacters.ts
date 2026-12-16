/**
 * Children's Book — which supporting characters belong on WHICH page.
 *
 * Siblings and the parent's free-text "extra characters" used to be pasted into every page prompt (and into every scene
 * description), so the image model drew them in every picture. Here a character is shown on a page only when that page's
 * text (or its still-valid scene description) names them; other pages get an explicit "only the main character" line.
 * Not here: the prompt fragments themselves (bookCharacterDetailsService.ts) and the recurring-creature cast (bookCastService.ts).
 * Exports: isMentionedOnPage, extrasMentionedOnPage, siblingsMentionedOnPage, pageCharactersPromptLines.
 */
import { extraCharactersPromptLine, siblingsPromptLine } from './bookCharacterDetailsService';

// Words of a free-text description that say nothing about WHO it is (so they must not trigger a match on their own).
const STOP_WORDS = new Set([
  'with', 'that', 'from', 'their', 'there', 'named', 'called', 'little', 'small', 'big', 'friend', 'friends', 'also', 'and', 'the', 'who', 'which', 'some', 'very', 'old', 'young',
  'und', 'der', 'die', 'das', 'mit', 'ein', 'eine', 'les', 'des', 'avec', 'una', 'con', 'los', 'las',
]);

const GEORGIAN = /[Ⴀ-ჿ]/;

function words(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// Georgian (and most inflected languages) change the END of a name: ანდრია → ანდრიას / ანდრიამ. Matching on a stem
// as a word PREFIX catches those; very short Latin words stay exact so "dog" never matches "door".
function stemOf(token: string): string {
  if (GEORGIAN.test(token)) return token.length >= 3 ? token.slice(0, -1) : token;
  if (token.length >= 7) return token.slice(0, -2);
  if (token.length >= 5) return token.slice(0, -1);
  return token;
}

/** True when `label` (a name, or a role like "ძმა" / "grandma") is named in `pageText`. */
export function isMentionedOnPage(label: string, pageText: string): boolean {
  const haystack = words(pageText);
  if (!haystack.length) return false;
  const tokens = words(label).filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
  return tokens.some((token) => {
    const stem = stemOf(token);
    return haystack.some((w) => (stem.length === token.length ? w === token : w.startsWith(stem)));
  });
}

type Sibling = { name: string; age?: number; appearance?: string; photoKey?: string };

export function siblingsMentionedOnPage<T extends { siblings?: Sibling[] }>(config: T | null | undefined, pageText: string): T {
  const kept = (config?.siblings ?? []).filter((s) => isMentionedOnPage(s.name, pageText));
  return { ...(config ?? {}), siblings: kept } as T;
}

export function extrasMentionedOnPage(config: { extraCharacters?: string | null } | null | undefined, pageText: string): { extraCharacters?: string } {
  const text = config?.extraCharacters?.trim();
  return text && isMentionedOnPage(text, pageText) ? { extraCharacters: text } : {};
}

/**
 * The prompt lines for the main character's siblings / the parent's extra characters on ONE page. `pageText` is the page's
 * story text plus (only while it still describes that text) its scene description.
 */
export function pageCharactersPromptLines(
  characterBible: { siblings?: Sibling[]; extraCharacters?: string | null } | null | undefined,
  pageText: string
): string {
  const siblings = siblingsPromptLine(siblingsMentionedOnPage(characterBible, pageText));
  const extras = extraCharactersPromptLine(extrasMentionedOnPage(characterBible, pageText) as any);
  if (siblings || extras) return [siblings, extras, 'Draw ONLY the characters named in this page text; do not add any other family member or animal.'].filter(Boolean).join(' ');
  const hasOthers = (characterBible?.siblings?.length ?? 0) > 0 || Boolean(characterBible?.extraCharacters?.trim());
  return hasOthers
    ? 'On this page draw only the main character and whatever this page text names. The siblings, family members and animals of other pages are NOT in this scene.'
    : '';
}
