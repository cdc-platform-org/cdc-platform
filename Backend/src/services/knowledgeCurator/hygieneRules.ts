/**
 * RAG hygiene - the pure rules behind the "problem materials" queue (no I/O, unit-tested in __tests__/hygieneRules.test.ts).
 * Exports: OUTDATED_AFTER_DAYS, OLD_YEAR_GAP, RECENT_REVIEW_DAYS, LinkVerdict, classifyLinkFailure, newestYearIn, normalizeTitle,
 *          TitleKey, titleKey, titleSimilarity, isSimilarTitle, DuplicateMatch, ISSUE_REASON.
 *
 * Deterministic on purpose (docs/DETERMINISTIC_FIRST.md): which link failure counts as "broken", which text looks outdated and
 * which two entries look like duplicates is decided by code, never by a model. The DB side is hygiene.ts; the queue itself is
 * knowledgeBase/issues.ts. Reasons are Georgian: the admin reads them in the knowledge centre.
 */

/** A document not confirmed (reviewedAt, else createdAt) for this many days is "outdated", unless its folder sets stalenessDays. */
export const OUTDATED_AFTER_DAYS = 180;
/** The newest year a text mentions is this many years behind the current one: the text probably describes an old state. */
export const OLD_YEAR_GAP = 3;
/** An admin confirmed the text this recently: the year heuristic does not second-guess them. */
export const RECENT_REVIEW_DAYS = 30;

/**
 * definitive = queue it at once (the page is gone or leads nowhere); transient = queue it only at the second failure in a row
 * (a server hiccup or a slow answer is common); none = the page is alive, it only refuses robots or is not a text page.
 */
export interface LinkVerdict {
  severity: 'definitive' | 'transient' | 'none';
  reason: string;
}

// Codes of curatorFetch / urlGuard that, on a redirect hop, mean the link now leads somewhere it may not go.
const DEAD_END_CODES = new Set(['NOT_ALLOWED', 'NOT_HTTPS', 'IP_LITERAL', 'BAD_PORT', 'CREDENTIALS', 'PRIVATE_ADDRESS', 'INVALID_URL']);
const ALIVE_CODES = new Set(['LOGIN_WALL', 'TOO_LARGE', 'BAD_CONTENT_TYPE']);

/** What a failed link check means for the queue. `reason` is the checker's "CODE: message" string. */
export function classifyLinkFailure(status: number | null, reason: string | null): LinkVerdict {
  const code = (reason ?? '').split(':')[0].trim();
  if (status === 404 || status === 410) return { severity: 'definitive', reason: `ბმული გატეხილია (${status})` };
  if (status === 429 || ALIVE_CODES.has(code)) return { severity: 'none', reason: 'გვერდი ცოცხალია, მაგრამ რობოტებს არ უშვებს' };
  if (code === 'TOO_MANY_REDIRECTS') return { severity: 'definitive', reason: 'გადამისამართების ჩიხი (ზედმეტად ბევრი redirect)' };
  if (DEAD_END_CODES.has(code)) return { severity: 'definitive', reason: 'გადამისამართების ჩიხი: ბმული დაუშვებელ მისამართზე მიდის' };
  if (status !== null && status >= 500) return { severity: 'transient', reason: `სერვერის შეცდომა (${status})` };
  if (code === 'TIMEOUT') return { severity: 'transient', reason: 'საიტი დროულად არ პასუხობს (timeout)' };
  if (code === 'NETWORK') return { severity: 'transient', reason: 'საიტთან კავშირი ვერ დამყარდა' };
  if (status !== null && status >= 400) return { severity: 'transient', reason: `ბმული შეცდომას აბრუნებს (${status})` };
  return { severity: 'transient', reason: 'ბმული ვერ შემოწმდა' };
}

// A year as a whole number (not part of a longer number, a phone or a price like 12000), from 2005: older "years" are mostly
// numbers that are not years at all, and anything that old is caught by the age rule anyway.
const YEAR = /(?<![0-9])(20[0-9]{2})(?![0-9])/g;

/** The newest plausible year (2005 .. currentYear) the text mentions, or null. */
export function newestYearIn(text: string, currentYear: number): number | null {
  let newest: number | null = null;
  for (const match of text.matchAll(YEAR)) {
    const year = Number(match[1]);
    if (year >= 2005 && year <= currentYear && (newest === null || year > newest)) newest = year;
  }
  return newest;
}

/** Lower case, letters and digits only (any script), single spaces. */
export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** A title prepared once for many comparisons: its normalised form and its word set (words of two letters or more). */
export interface TitleKey {
  norm: string;
  tokens: ReadonlySet<string>;
}

export function titleKey(title: string): TitleKey {
  const norm = normalizeTitle(title);
  return { norm, tokens: new Set(norm.split(' ').filter((token) => token.length > 1)) };
}

/** Jaccard similarity of the two titles' word sets (0..1). */
export function titleSimilarity(a: string | TitleKey, b: string | TitleKey): number {
  const ta = (typeof a === 'string' ? titleKey(a) : a).tokens;
  const tb = (typeof b === 'string' ? titleKey(b) : b).tokens;
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const token of ta) if (tb.has(token)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/** The same title once normalised, or (both at least three words) at least 80% of the words in common. */
export function isSimilarTitle(a: string | TitleKey, b: string | TitleKey): boolean {
  const ka = typeof a === 'string' ? titleKey(a) : a;
  const kb = typeof b === 'string' ? titleKey(b) : b;
  if (ka.norm.length >= 4 && ka.norm === kb.norm) return true;
  return ka.tokens.size >= 3 && kb.tokens.size >= 3 && titleSimilarity(ka, kb) >= 0.8;
}

export type DuplicateMatch = 'url' | 'content' | 'title';

const MATCH_LABEL: Record<DuplicateMatch, string> = { url: 'იგივე ბმული', content: 'იგივე ტექსტი', title: 'მსგავსი სათაური' };

export const ISSUE_REASON = {
  outdatedAge: (days: number, limit: number) => `${days} დღეა არ განახლებულა (ზღვარი ${limit} დღე)`,
  outdatedYear: (year: number) => `ტექსტში უახლესი ნახსენები წელია ${year}`,
  duplicate: (otherTitle: string, match: DuplicateMatch) => `დუბლიკატი: „${otherTitle}“ - ${MATCH_LABEL[match]}`,
} as const;
