/**
 * Aia knowledge - does the platform knowledge base hold material on a topic?
 * Exports: STEM_LENGTH, MIN_PASSAGES, scrubPersonalData, stemOf, topicTerms, topicKey, sameTopic,
 * requiredTerms, passageMatches, findTopicCoverage, clearKnowledgeIndex, TopicCoverage.
 *
 * The platform-wide knowledge base is cdc_knowledge_documents (admin -> bot knowledge): uploaded
 * files split into passages. It has no vectors, so this check is a plain keyword one, made tolerant
 * of word endings: a Georgian case ending is stripped and every word is cut to its first STEM_LENGTH
 * letters, so "დიზაინი" and "დიზაინის" meet (so do "ენა" and "ენის"), and so do "design" and "designer". A passage MATCHES the topic when it contains enough of the
 * topic's key words (see requiredTerms); the topic is COVERED when at least MIN_PASSAGES passages match.
 * Limit, on purpose: no translation - a topic asked in German finds Georgian passages only where the
 * same names (tools, brands) appear. Passages are cached for a minute (ONE shared load even when many
 * checks start on a cold cache - the admin list checks up to 200 topics at once); uploading or deleting
 * a document clears the cache at once (routes/admin/adminKnowledge.ts).
 * Where it is used: knowledgeGate.ts (the check before a course is shown), gapService.ts (the admin list).
 */
import { prisma } from '../../lib/prisma';

/** Words are compared by their first STEM_LENGTH letters (Georgian is heavily inflected). */
export const STEM_LENGTH = 6;
/**
 * Matching passages that make a topic "covered". One, on purpose: an upload is split into passages of up to
 * ~4000 characters, so a short focused document is a SINGLE passage and must be enough; a wrongly refused
 * course (material exists) costs more than a wrongly shown one (the status quo before this check existed).
 */
export const MIN_PASSAGES = 1;
const MIN_SHARE = 0.6;
const MAX_TERMS = 12;
const CACHE_TTL_MS = 60_000;

// Words that appear in a request but name no subject ("I want to learn ... course", "basics of").
const STOP_WORDS = new Set([
  // Georgian (the endings are what is left of "AI-ით", "Figma-ში", "ვებ-ზე" once the hyphen splits the word)
  'მინდა', 'ვისწავლო', 'ვისწავლოთ', 'ვისწავლი', 'სწავლა', 'სწავლის', 'კურსი', 'კურსს', 'კურსის', 'და', 'ან', 'თუ', 'რომ', 'არ', 'კი', 'ეს', 'ის', 'მე', 'ჩემი', 'ახალი', 'საფუძვლები', 'საფუძვლების', 'შესავალი',
  'ით', 'ში', 'ზე', 'თვის', 'მა', 'ად', 'ებს', 'ები',
  // English
  'the', 'and', 'for', 'with', 'how', 'learn', 'learning', 'want', 'course', 'courses', 'basics', 'basic', 'intro', 'introduction', 'about', 'from', 'into', 'your', 'my', 'new',
  'to', 'of', 'in', 'on', 'at', 'is', 'are', 'be', 'an', 'it', 'as', 'by', 'or',
  // German
  'und', 'der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'für', 'mit', 'von', 'zum', 'zur', 'zu', 'im', 'am', 'um', 'ab', 'kurs', 'lernen', 'grundlagen', 'möchte', 'will', 'einführung',
  // Spanish
  'curso', 'aprender', 'quiero', 'para', 'con', 'los', 'las', 'del', 'una', 'de', 'la', 'el', 'en', 'un', 'por', 'básico', 'basico', 'introducción',
  // French
  'cours', 'apprendre', 'veux', 'pour', 'avec', 'les', 'des', 'une', 'du', 'le', 'et', 'au', 'bases', 'introduction',
  // Turkish
  'ile', 've', 'bir', 'bu', 'için', 'öğrenmek', 'temel', 'temelleri', 'istiyorum', 'giriş',
  // Ukrainian
  'хочу', 'курс', 'вчити', 'навчання', 'основи', 'для', 'та', 'або', 'вступ', 'до', 'на', 'по', 'за', 'із', 'про', 'від',
  // Armenian
  'ուզում', 'դասընթաց', 'սովորել', 'հիմունքներ',
  // Azerbaijani
  'və', 'ilə', 'üçün', 'kurs', 'öyrənmək', 'əsasları', 'istəyirəm',
]);

// What a guest typed ends up in the goal and the module titles. E-mail addresses and phone numbers are removed
// before a topic is searched or stored (they would never match a document, and must not sit in the admin list).
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const PHONE = /\+?\d[\d\s().-]{6,}\d/g;
export function scrubPersonalData(text: string, max: number): string {
  return text.replace(EMAIL, ' ').replace(PHONE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Lowercased letter/digit runs of 2+ characters (Georgian, Latin, Cyrillic, Armenian, code names). NFKC first, so a
// document saved with combining marks or ligatures ("ﬁnance") reads the same as the topic. No cap on the length:
// a long passage must be read to its end.
const WORD = /[\p{L}\p{N}_$]{2,}/gu;
const words = (text: string): string[] => text.normalize('NFKC').toLowerCase().match(WORD) ?? [];

// Georgian case endings, longest first. Stripped before the cut, so even the short words meet: "ენა" / "ენის".
const GEORGIAN = /^[ა-ჿ]+$/;
const GEORGIAN_ENDINGS = ['ებზე', 'ებში', 'ებით', 'თვის', 'ებს', 'ები', 'ზე', 'ში', 'ით', 'ად', 'ის', 'მა', 'ს', 'ა', 'ი', 'ო', 'ე'];

/** The comparable form of a word: a Georgian case ending removed (two letters stay), then the first STEM_LENGTH letters. */
export function stemOf(word: string): string {
  let stem = word;
  if (GEORGIAN.test(stem)) {
    const ending = GEORGIAN_ENDINGS.find((e) => stem.endsWith(e) && stem.length - e.length >= 2);
    if (ending) stem = stem.slice(0, -ending.length);
  }
  return stem.slice(0, STEM_LENGTH);
}

/** The key words of a topic, as stems, in first-seen order (at most MAX_TERMS). */
export function topicTerms(topic: string): string[] {
  const terms = new Set<string>();
  for (const word of words(topic)) {
    if (STOP_WORDS.has(word)) continue;
    terms.add(stemOf(word));
    if (terms.size >= MAX_TERMS) break;
  }
  return [...terms];
}

/** Two goals name the same subject when the key words of one are all among the key words of the other (a reworded goal: "design" / "graphic design with AI"). */
export function sameTopic(a: string, b: string): boolean {
  const termsA = topicTerms(a);
  const termsB = topicTerms(b);
  if (termsA.length === 0 || termsB.length === 0) return false;
  const setA = new Set(termsA);
  const setB = new Set(termsB);
  return termsA.every((term) => setB.has(term)) || termsB.every((term) => setA.has(term));
}

/** Order-independent key of a topic ("" when it has no key words), so two spellings of one topic share a row. */
export function topicKey(topic: string): string {
  return topicTerms(topic).sort().join(' ');
}

/** How many of the topic's key words a passage must contain: all of one or two, otherwise about 60%. */
export function requiredTerms(count: number): number {
  return count <= 2 ? count : Math.ceil(count * MIN_SHARE);
}

export function passageMatches(terms: readonly string[], passageStems: ReadonlySet<string>): boolean {
  if (terms.length === 0) return false;
  let hits = 0;
  for (const term of terms) if (passageStems.has(term)) hits++;
  return hits >= requiredTerms(terms.length);
}

export interface TopicCoverage {
  /** false = the topic has no key words, so nothing can be judged (callers let the course through). */
  judged: boolean;
  covered: boolean;
  /** Passages that matched. */
  passages: number;
  /** Up to five source files of the matching passages. */
  sources: string[];
  terms: string[];
}

interface Passage {
  source: string;
  stems: Set<string>;
}

let cache: { loadedAt: number; passages: Passage[] } | null = null;
// The load that is running right now, shared by every caller that arrives meanwhile. `generation` changes
// on every clearKnowledgeIndex(), so a load that started BEFORE an upload can never put its stale passages back.
let loading: Promise<Passage[]> | null = null;
let generation = 0;

export function clearKnowledgeIndex(): void {
  cache = null;
  loading = null; // a load that is running now may hold the old documents: the next caller starts a fresh one
  generation++;
}

function loadPassages(): Promise<Passage[]> {
  if (cache && Date.now() - cache.loadedAt < CACHE_TTL_MS) return Promise.resolve(cache.passages);
  if (loading) return loading;
  const startedIn = generation;
  const load = (async () => {
    const rows = await prisma.cdcKnowledgeDocument.findMany({ select: { sourceFilename: true, content: true } });
    const passages = rows.map((row) => ({ source: row.sourceFilename, stems: new Set(words(row.content).map(stemOf)) }));
    if (startedIn === generation) cache = { loadedAt: Date.now(), passages };
    return passages;
  })();
  loading = load;
  const done = () => {
    if (loading === load) loading = null;
  };
  load.then(done, done);
  return load;
}

export async function findTopicCoverage(topic: string): Promise<TopicCoverage> {
  const terms = topicTerms(topic);
  if (terms.length === 0) return { judged: false, covered: true, passages: 0, sources: [], terms };
  const matching = (await loadPassages()).filter((passage) => passageMatches(terms, passage.stems));
  return {
    judged: true,
    covered: matching.length >= MIN_PASSAGES,
    passages: matching.length,
    sources: [...new Set(matching.map((passage) => passage.source))].slice(0, 5),
    terms,
  };
}
