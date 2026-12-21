/**
 * Course generation from knowledge sources - the pure rules (no I/O, tested without a database):
 * which index chunks a picked selection may use, which of them fit the prompt, how they are labelled for citations,
 * and the deterministic warnings (script / locale mismatch, coverage of the course's own words).
 * Exports: isGlossaryDocument, scriptShare, dominantScript, localeWarning, filterEntries, coverageShare,
 * selectGroundingChunks, fairShares, labelSources, groupHitsByDocument.
 * The I/O around these lives in sources.ts; the folder subtree rule is shared with the ready-made course agent.
 * Aia hub folders (tools / links / media, knowledgeBase/hubEntries.ts) hold workspace links, not teaching material: skipped.
 */
import type { IndexEntry } from '../knowledgeBase';
import { HUB_FOLDER_SLUGS } from '../knowledgeBase/hubEntries';
import type { GroundingSource, RagWarning } from './types';
import { MAX_GROUNDING_CHARS, MAX_GROUNDING_CHUNKS } from './types';

// The library has no "glossary" resource type: a glossary set is recognised by its catalogue type or its name, in the
// site's languages (glossary, ტერმინები / ლექსიკონი, Glossar, glosario, glossaire, словник, sözlük, lüğət, բառարան).
const GLOSSARY_NAME = /glossar|glosario|glossaire|terminolog|vocabular|ტერმინ|ლექსიკონ|словник|глосар|sözlük|lüğət|terminlər|բառարան|տերմին/i;

export function isGlossaryDocument(doc: { title?: string | null; sourceFilename: string; sourceType?: string | null }): boolean {
  if (doc.sourceType?.toLowerCase() === 'glossary') return true;
  return GLOSSARY_NAME.test(`${doc.title ?? ''} ${doc.sourceFilename}`);
}

const GEORGIAN = /[\u10A0-\u10FF\u1C90-\u1CBF\u2D00-\u2D2F]/g;
const LATIN = /[A-Za-z\u00C0-\u024F]/g;
const LETTER = /\p{L}/gu;

/** Share of letters per script in the texts (0..1 each); `letters` = how many letters were counted. */
export function scriptShare(texts: readonly string[]): { ka: number; latin: number; other: number; letters: number } {
  let ka = 0;
  let latin = 0;
  let letters = 0;
  for (const t of texts) {
    ka += t.match(GEORGIAN)?.length ?? 0;
    latin += t.match(LATIN)?.length ?? 0;
    letters += t.match(LETTER)?.length ?? 0;
  }
  if (letters === 0) return { ka: 0, latin: 0, other: 0, letters: 0 };
  return { ka: ka / letters, latin: latin / letters, other: Math.max(0, letters - ka - latin) / letters, letters };
}

/** The script a document is mostly written in, for the picker's small KA / EN badge. */
export function dominantScript(share: ReturnType<typeof scriptShare>): 'ka' | 'latin' | 'other' | 'mixed' | 'unknown' {
  if (share.letters === 0) return 'unknown';
  if (share.ka >= 0.7) return 'ka';
  if (share.latin >= 0.7) return 'latin';
  if (share.other >= 0.7) return 'other';
  return 'mixed';
}

/** Below this share of the generation language's script the admin is warned (translation from sources needs a terminology check). */
const LOCALE_MIN_SHARE = 0.3;

export function localeWarning(language: 'ka' | 'en', share: ReturnType<typeof scriptShare>): RagWarning | null {
  if (share.letters === 0) return null;
  const own = language === 'ka' ? share.ka : share.latin;
  return own < LOCALE_MIN_SHARE ? { code: 'LOCALE_MISMATCH', share: Math.round(own * 100) / 100 } : null;
}

/**
 * The index chunks the selection may use. The index (knowledgeIndex.ts) already holds ONLY published + public documents,
 * so a picked draft, archived, internal or AI-only document simply has no chunk here (sources.ts reports it as skipped).
 * `folderIds` must already include sub-folders; a chunk without a folder belongs to the "uncategorized" folder.
 */
export function filterEntries<E extends Pick<IndexEntry, 'sourceFilename' | 'folderId' | 'folderSlug'>>(
  entries: readonly E[],
  selection: { folderIds: readonly string[]; sourceKeys: readonly string[] },
  options: { uncategorizedId?: string | null } = {}
): E[] {
  const folders = new Set(selection.folderIds);
  const keys = new Set(selection.sourceKeys);
  return entries.filter((e) => {
    if (e.folderSlug && HUB_FOLDER_SLUGS.has(e.folderSlug)) return false;
    if (keys.has(e.sourceFilename)) return true;
    const folder = e.folderId ?? options.uncategorizedId ?? null;
    return folder !== null && folders.has(folder);
  });
}

/** Share (0..1) of the course's key word stems found in the chunks (text or title / folder context); null when there are none. */
export function coverageShare(terms: readonly string[], entries: readonly Pick<IndexEntry, 'stems' | 'contextStems'>[]): number | null {
  if (terms.length === 0) return null;
  const found = terms.filter((t) => entries.some((e) => e.stems.has(t) || e.contextStems.has(t))).length;
  return Math.round((found / terms.length) * 100) / 100;
}

export interface RankedChunk<E> {
  entry: E;
  score: number;
  /** Position in the index (reading order of a document). */
  position: number;
}

/**
 * Which ranked chunks go into the prompt: round-robin over documents (each picked document first gives its best chunk,
 * then its second best, ...) so one long document cannot crowd out the others, within a chunk and character budget.
 * The result is grouped by document and in reading order, which keeps each document's context coherent for the model.
 */
export function selectGroundingChunks<E extends Pick<IndexEntry, 'sourceFilename' | 'content'>>(
  ranked: readonly RankedChunk<E>[],
  limits: { maxChunks: number; maxChars: number } = { maxChunks: MAX_GROUNDING_CHUNKS, maxChars: MAX_GROUNDING_CHARS }
): { chosen: RankedChunk<E>[]; truncated: boolean } {
  const byDoc = new Map<string, RankedChunk<E>[]>();
  for (const r of [...ranked].sort((a, b) => b.score - a.score || a.position - b.position)) {
    byDoc.set(r.entry.sourceFilename, [...(byDoc.get(r.entry.sourceFilename) ?? []), r]);
  }
  const docOrder = [...byDoc.keys()];
  const chosen: RankedChunk<E>[] = [];
  let chars = 0;
  const deepest = Math.max(0, ...[...byDoc.values()].map((list) => list.length));
  outer: for (let round = 0; round < deepest; round++) {
    for (const key of docOrder) {
      const candidate = byDoc.get(key)![round];
      if (!candidate) continue;
      if (chosen.length >= limits.maxChunks) break outer;
      if (chars + candidate.entry.content.length > limits.maxChars) continue;
      chosen.push(candidate);
      chars += candidate.entry.content.length;
    }
  }
  const rank = new Map(docOrder.map((key, i) => [key, i]));
  chosen.sort((a, b) => rank.get(a.entry.sourceFilename)! - rank.get(b.entry.sourceFilename)! || a.position - b.position);
  return { chosen, truncated: chosen.length < ranked.length };
}

/**
 * Cuts texts so that together they fit `room` (each also costs `gap` characters): none is dropped, and what a short one does not
 * need goes to the longer ones. The order is kept.
 */
export function fairShares(texts: readonly string[], room: number, gap = 0): string[] {
  const out = [...texts];
  let left = room;
  [...texts.entries()].sort(([, a], [, b]) => a.length - b.length).forEach(([index, text], n) => {
    const share = Math.max(0, Math.floor(left / (texts.length - n)) - gap);
    const cut = text.slice(0, share);
    const space = cut.lastIndexOf(' ');
    out[index] = text.length <= share ? text : cut.slice(0, space > share / 2 ? space : share);
    left -= out[index].length + gap;
  });
  return out;
}

const EXCERPT_CHARS = 220;

/** "S1".."Sn" labels in prompt order; these are the only ids a citation may use. */
export function labelSources(
  chosen: readonly { entry: Pick<IndexEntry, 'sourceFilename' | 'title' | 'documentId' | 'chunkId' | 'content'>; glossary: boolean }[]
): GroundingSource[] {
  return chosen.map(({ entry, glossary }, i) => ({
    id: `S${i + 1}`,
    sourceKey: entry.sourceFilename,
    title: entry.title,
    documentId: entry.documentId,
    chunkId: entry.chunkId,
    kind: glossary ? 'glossary' : 'document',
    excerpt: entry.content.replace(/\s+/g, ' ').trim().slice(0, EXCERPT_CHARS),
  }));
}

/** Auto-match: search hits grouped into documents, best first. */
export function groupHitsByDocument(
  hits: readonly { entry: Pick<IndexEntry, 'sourceFilename' | 'title' | 'folderId' | 'folderSlug'>; score: number }[],
  limit: number
): { key: string; title: string; folderId: string | null; score: number }[] {
  const best = new Map<string, { key: string; title: string; folderId: string | null; score: number }>();
  for (const { entry, score } of hits) {
    if (entry.folderSlug && HUB_FOLDER_SLUGS.has(entry.folderSlug)) continue;
    const seen = best.get(entry.sourceFilename);
    if (!seen || score > seen.score) best.set(entry.sourceFilename, { key: entry.sourceFilename, title: entry.title, folderId: entry.folderId, score: Math.round(score * 100) / 100 });
  }
  return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
}
