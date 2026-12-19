/**
 * Aia RAG auto-ingestion - the pure rules (no I/O): which tools may feed the knowledge base, how a text is cleaned,
 * fingerprinted, classified into a subject folder and cut into knowledge-base rows.
 * Exports: SOURCE_TOOLS, SourceTool, TOOL_LABELS, TEACHER_SOURCE_TOOLS, TEACHER_TERMS_BASIS, AUTO_PREFIX, MIN_TEXT_CHARS,
 *          MAX_TEXT_CHARS, ROW_CHARS, SUBJECT_SLUGS, SubjectSlug, normalizeForHash, contentHash, autoSourceFilename,
 *          isAutoSourceFilename, REDACTED, redactPersonalData, countPersonalData, prepareText, classifySubject,
 *          sourceFolderSlug, packRows.
 * The writer (ingest.ts), the folder routing (folders.ts) and the usefulness filter (quality.ts) use these; tests cover
 * them without a database.
 *
 * Why the fingerprint is the document name: a knowledge-base document is "all rows of one sourceFilename", so
 * `aia-auto/<sha256>` makes "is this exact material already there?" one indexed lookup and needs no new column.
 */
import { createHash } from 'crypto';
import { redactIakoSecrets } from '../iako/iakoSecretSafety';
import { splitIntoChunks } from '../knowledgeBase/chunking';
import { stemOf, words } from '../knowledgeBase/textTerms';

// Only places where a teacher or an admin uploads TEACHING material. Never: student submissions, pitch decks, exam papers,
// Educator Hub outputs (grades, parent letters, SEN notes) or the business chatbots of routes/agents.ts.
export const SOURCE_TOOLS = ['course-mentor', 'teacher-toolkit', 'iako-profile'] as const;
export type SourceTool = (typeof SOURCE_TOOLS)[number];

export const TOOL_LABELS: Record<SourceTool, { ka: string; en: string }> = {
  'course-mentor': { ka: 'Course Mentor', en: 'Course Mentor' },
  'teacher-toolkit': { ka: 'ტრენერის მასალა', en: 'Trainer material' },
  'iako-profile': { ka: 'IAKO ასისტენტი', en: 'IAKO assistant' },
};

// Where a teacher who is not staff feeds the knowledge base too (owner's decision 2026-12-18, site Terms section 6 of
// 2026-12-19). NOT the trainer's catalog-course material (teacher-toolkit): its upload form and the Terms promise that it
// stays in that course unless the trainer opts in (materialRights/sharing.ts), so it keeps that consent path.
export const TEACHER_SOURCE_TOOLS: readonly SourceTool[] = ['course-mentor'];
/**
 * Stored as originConsentId on a non-staff teacher's copy: the basis it was copied under. It also reuses the lock of a
 * consent copy (knowledgeBase/documents.ts updateDocument): an admin can publish it, but not make it PUBLIC or edit its text.
 */
export const TEACHER_TERMS_BASIS = 'site-terms:2026-12-19';

export const AUTO_PREFIX = 'aia-auto/';
/** Shorter than this is a heading or a stray line, not material worth reviewing. */
export const MIN_TEXT_CHARS = 200;
/** Same cap as a consent copy (materialRights/sharing.ts): the knowledge base is not a store for whole textbooks. */
export const MAX_TEXT_CHARS = 200_000;
/** One knowledge-base row (the admin upload also stores rows of about this size). */
export const ROW_CHARS = 4000;

/** Whitespace- and Unicode-form-insensitive, so a re-export of the same file (CRLF, NBSP, NFD) counts as the same material. */
export function normalizeForHash(text: string): string {
  return text.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

export function contentHash(text: string): string {
  return createHash('sha256').update(normalizeForHash(text), 'utf8').digest('hex');
}

export const autoSourceFilename = (hash: string) => `${AUTO_PREFIX}${hash}`;
export const isAutoSourceFilename = (name: string) => name.startsWith(AUTO_PREFIX);

// Contact details and Georgian personal numbers are removed. Line breaks are kept: the chunker cuts on paragraphs.
// Plain digit runs are left alone on purpose (years, prices, formulas are teaching content). The number borders allow
// sentence punctuation ("599123456, ...") but not a decimal part ("3.599123456").
//
// An upload can hold 3M characters and this runs on the API's event loop, so every pattern must stay linear: a "+" run that
// can start at any of its own characters is quadratic (one 10k-character "word" took seconds). Hence the lookbehinds.
const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const PHONE_INTL = /\+\d{1,3}[ .-]?\(?\d{1,4}\)?(?:[ .-]?\d{2,4}){2,4}/g;
const NOT_AFTER_NUMBER = '(?<!\\d|\\d[.,])';
const NOT_BEFORE_NUMBER = '(?!\\d|[.,]\\d)';
// Any grouping of a Georgian mobile ("599 12 34 56", "599 123 456", "995599123456"), but not a round sum ("500 000 000") or a
// row of round numbers ("500 600 700", font weights).
const GE_MOBILE = new RegExp(`${NOT_AFTER_NUMBER}(?:995[ .-]?)?(?!\\d{3}000000|\\d{2}0[ .]\\d{2}0[ .]\\d{2}0)5\\d{2}(?:[ .-]?\\d){6}${NOT_BEFORE_NUMBER}`, 'g');
const PERSONAL_NUMBER = new RegExp(`${NOT_AFTER_NUMBER}(?:\\d{11}|\\d{3}[ -]\\d{3}[ -]\\d{5})${NOT_BEFORE_NUMBER}`, 'g');
export const REDACTED = '[…]';

// EMAIL twice: of two addresses glued together ("a@x.ge-b@y.ge") the second starts a run only once the first is removed.
const PERSONAL_DATA = [EMAIL, EMAIL, PHONE_INTL, GE_MOBILE, PERSONAL_NUMBER];

export function redactPersonalData(text: string): string {
  return PERSONAL_DATA.reduce((rest, pattern) => rest.replace(pattern, REDACTED), text);
}

/** How many contact details / personal numbers a text holds (quality.ts: a contact list or class register is not material). */
export function countPersonalData(text: string): number {
  let rest = text;
  let count = 0;
  // In the same order as redactPersonalData, each match removed before the next pattern: "+995 599 ..." counts once, not twice.
  for (const pattern of PERSONAL_DATA) {
    count += rest.match(pattern)?.length ?? 0;
    rest = rest.replace(pattern, REDACTED);
  }
  return count;
}

/** The text as it is stored: secrets and personal data removed, blank-line runs collapsed. The hash is taken of this. */
export function prepareText(raw: string): string {
  return redactPersonalData(redactIakoSecrets(raw).text)
    .replace(/\r\n?/g, '\n')
    .replace(/(?<![ \t])[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// The six standard folders seeded by migration 20261128190000_knowledge_library (minus "uncategorized", the fallback).
export const SUBJECT_SLUGS = ['design-graphics', 'programming-web', 'video-audio-3d', 'ai-tools', 'business-office'] as const;
export type SubjectSlug = (typeof SUBJECT_SLUGS)[number] | 'uncategorized';

// Words, not stems: each is cut with the knowledge base's own stemmer, so "დიზაინი" / "დიზაინის" / "design" / "designer" all count.
// Left out on purpose because their stem means something else too: "programming" / "პროგრამირება" (stem of "programme" /
// "სასწავლო პროგრამა", a curriculum) and "ხელოვნური" (artificial: same stem as "ხელოვნება", art).
const SUBJECT_WORDS: Record<(typeof SUBJECT_SLUGS)[number], string[]> = {
  'design-graphics': ['design', 'designer', 'graphic', 'photoshop', 'illustrator', 'figma', 'canva', 'gimp', 'inkscape', 'logo', 'typography', 'branding', 'poster', 'banner', 'დიზაინი', 'დიზაინერი', 'გრაფიკა', 'ლოგო', 'ტიპოგრაფია', 'ბრენდინგი', 'პოსტერი', 'ბანერი', 'ფოტოშოპი', 'ილუსტრატორი'],
  'programming-web': ['code', 'coding', 'javascript', 'typescript', 'python', 'java', 'html', 'css', 'react', 'nodejs', 'git', 'github', 'sql', 'database', 'api', 'frontend', 'backend', 'algorithm', 'web', 'website', 'კოდი', 'ვებ', 'ვებსაიტი', 'ალგორითმი', 'ცვლადი', 'მონაცემთა'],
  'video-audio-3d': ['video', 'audio', 'sound', 'music', 'podcast', 'montage', 'blender', 'davinci', 'premiere', 'obs', 'animation', '3d', 'render', 'ვიდეო', 'აუდიო', 'მუსიკა', 'პოდკასტი', 'მონტაჟი', 'ანიმაცია', 'რენდერი'],
  'ai-tools': ['ai', 'chatgpt', 'gpt', 'llm', 'prompt', 'prompting', 'gemini', 'claude', 'copilot', 'midjourney', 'automation', 'neural', 'ინტელექტი', 'პრომპტი', 'ავტომატიზაცია', 'ნეირონული'],
  'business-office': ['business', 'marketing', 'sales', 'startup', 'investor', 'pitch', 'finance', 'accounting', 'excel', 'powerpoint', 'spreadsheet', 'management', 'entrepreneur', 'negotiation', 'budget', 'ბიზნესი', 'მარკეტინგი', 'გაყიდვები', 'სტარტაპი', 'ინვესტორი', 'ფინანსები', 'ბუღალტერია', 'მენეჯმენტი', 'მეწარმე', 'მოლაპარაკება', 'ბიუჯეტი', 'ექსელი'],
};
const SUBJECT_STEMS = Object.fromEntries(Object.entries(SUBJECT_WORDS).map(([slug, list]) => [slug, new Set(list.map(stemOf))])) as Record<(typeof SUBJECT_SLUGS)[number], Set<string>>;

const TITLE_WEIGHT = 3;
const TEXT_HITS_CAP = 3; // one word repeated on every page must not outvote the rest
const MIN_SCORE = 3;
const SAMPLE_CHARS = 20_000;

/**
 * The subject folder for a material: keyword hits in the course and material titles (weighted) and the first pages of
 * the text. Below MIN_SCORE, or a tie between two subjects, it goes to "uncategorized" for the admin to sort.
 */
export function classifySubject(input: { courseTitle?: string | null; materialTitle?: string | null; text: string }): SubjectSlug {
  const count = (text: string) => {
    const counts = new Map<string, number>();
    for (const word of words(text)) counts.set(stemOf(word), (counts.get(stemOf(word)) ?? 0) + 1);
    return counts;
  };
  const inTitles = count(`${input.courseTitle ?? ''} ${input.materialTitle ?? ''}`);
  const inText = count(input.text.slice(0, SAMPLE_CHARS));
  const scores = SUBJECT_SLUGS.map((slug) => {
    let score = 0;
    for (const stem of SUBJECT_STEMS[slug]) score += (inTitles.get(stem) ?? 0) * TITLE_WEIGHT + Math.min(inText.get(stem) ?? 0, TEXT_HITS_CAP);
    return { slug, score };
  }).sort((a, b) => b.score - a.score);
  const [best, second] = scores;
  if (best.score < MIN_SCORE || best.score === second.score) return 'uncategorized';
  return best.slug;
}

/** One folder per course (or assistant profile) and tool; stable, so every later material of that course lands in it. */
export function sourceFolderSlug(tool: SourceTool, containerId: string): string {
  return `auto-${tool}-${createHash('sha256').update(`${tool}:${containerId}`).digest('hex').slice(0, 12)}`;
}

/** Knowledge-base rows of at most ROW_CHARS, cut on the chunker's paragraph / sentence borders, never mid-word. */
export function packRows(text: string): string[] {
  const rows: string[] = [];
  let current = '';
  for (const chunk of splitIntoChunks(text)) {
    if (current && current.length + chunk.length + 2 > ROW_CHARS) {
      rows.push(current);
      current = '';
    }
    current = current ? `${current}\n\n${chunk}` : chunk;
  }
  if (current) rows.push(current);
  return rows;
}
