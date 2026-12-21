/**
 * Course generation from knowledge sources - reading the knowledge library: the admin picker, the auto-match, the
 * no-AI coverage check and the grounding context (top chunks + warnings) the syllabus prompt is built from.
 * Exports: loadCourseForGeneration, listCourseKnowledgeSources, autoMatchSources, resolveGrounding, checkSelection,
 * GroundingContext, CourseForGeneration, KnowledgeSelection.
 *
 * Verified = in the public knowledge index (knowledgeBase/knowledgeIndex.ts: status PUBLISHED and visibility PUBLIC). The
 * picker lists only those, and the grounding reads only the index, so a DRAFT, ARCHIVED, INTERNAL or AI_ONLY document can never
 * reach a syllabus even when its key is sent by hand: it is counted as skipped instead. Same rule as the ready-made course
 * agent (readyCourseAgent/ragSources.ts), whose folder subtree helper is reused here. The index is cached for up to a minute, so the
 * matches are checked against the database once more (sourceStatus.ts) before anything reaches a prompt or a preview's cache key.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { DEFAULT_FOLDER_SLUG, getKnowledgeIndex, rankEntries, searchKnowledge } from '../knowledgeBase';
import type { IndexEntry } from '../knowledgeBase';
import { embedQuery } from '../knowledgeBase/hybridSearch';
import { HUB_FOLDER_SLUGS } from '../knowledgeBase/hubEntries';
import { topicTerms } from '../knowledgeBase/textTerms';
import { folderSubtreeIds } from '../readyCourseAgent/ragSources';
import {
  coverageShare, dominantScript, filterEntries, groupHitsByDocument, isGlossaryDocument, labelSources, localeWarning, scriptShare, selectGroundingChunks,
} from './selection';
import { resolveSources } from './sourceStatus';
import { CourseRagError, GroundingSource, RagWarning } from './types';

export interface CourseForGeneration {
  id: string;
  title: string;
  description: string;
  status: string;
}

export interface KnowledgeSelection {
  folderIds: readonly string[];
  knowledgeSourceIds: readonly string[];
}

/** Below this share of the course's own words found in the sources, the admin is told the sources may not cover the course. */
const LOW_COVERAGE = 0.5;
const AUTO_MATCH_LIMIT = 8;

export async function loadCourseForGeneration(courseId: string): Promise<CourseForGeneration> {
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { id: true, title: true, description: true, status: true } });
  if (!course) throw new CourseRagError(404, 'Course not found.', 'COURSE_NOT_FOUND');
  return course;
}

const courseQuery = (course: Pick<CourseForGeneration, 'title' | 'description'>, focus?: string) =>
  [course.title, course.description, focus ?? ''].join('\n').slice(0, 1500);

function groupByDocument(entries: readonly IndexEntry[]): Map<string, IndexEntry[]> {
  const out = new Map<string, IndexEntry[]>();
  for (const e of entries) out.set(e.sourceFilename, [...(out.get(e.sourceFilename) ?? []), e]);
  return out;
}

/** The picker: folders (without the Aia hub folders) and the VERIFIED documents and glossary sets in them. */
export async function listCourseKnowledgeSources() {
  const [folders, index, rows] = await Promise.all([
    prisma.knowledgeFolder.findMany({ orderBy: [{ sortOrder: 'asc' }, { nameKa: 'asc' }], select: { id: true, slug: true, nameKa: true, nameEn: true, parentId: true } }),
    getKnowledgeIndex(),
    prisma.cdcKnowledgeDocument.findMany({ where: { chunkIndex: 0 }, orderBy: { title: 'asc' }, select: { sourceFilename: true, title: true, folderId: true, sourceType: true, updatedAt: true } }),
  ]);
  const hubIds = new Set(folders.filter((f) => HUB_FOLDER_SLUGS.has(f.slug)).map((f) => f.id));
  const uncategorizedId = folders.find((f) => f.slug === DEFAULT_FOLDER_SLUG)?.id ?? null;
  const indexed = groupByDocument(index.entries);
  const visible = rows.filter((r) => !(r.folderId && hubIds.has(r.folderId)));
  const documents = visible
    .filter((r) => indexed.has(r.sourceFilename))
    .map((r) => {
      const chunks = indexed.get(r.sourceFilename)!;
      return {
        key: r.sourceFilename,
        title: r.title ?? r.sourceFilename,
        folderId: r.folderId ?? uncategorizedId,
        kind: isGlossaryDocument(r) ? ('glossary' as const) : ('document' as const),
        script: dominantScript(scriptShare(chunks.slice(0, 3).map((c) => c.content))),
        chunks: chunks.length,
        updatedAt: r.updatedAt,
      };
    });
  return {
    folders: folders
      .filter((f) => !hubIds.has(f.id))
      .map((f) => ({
        id: f.id, nameKa: f.nameKa, nameEn: f.nameEn, parentId: f.parentId,
        verifiedCount: documents.filter((d) => d.folderId === f.id).length,
        glossaryCount: documents.filter((d) => d.folderId === f.id && d.kind === 'glossary').length,
      })),
    documents,
    // Drafts, trash and internal material exist but cannot be picked: shown as a number so the admin knows why they are missing.
    unverifiedCount: visible.length - documents.length,
  };
}

/** "Auto-match from title/context": the verified documents the course's title and description are about (search only, no model). */
export async function autoMatchSources(course: CourseForGeneration, focus?: string) {
  const { hits, mode } = await searchKnowledge(courseQuery(course, focus), { topK: 40, relevantOnly: true });
  const matches = groupHitsByDocument(hits, AUTO_MATCH_LIMIT);
  return { knowledgeSourceIds: matches.map((m) => m.key), folderIds: [] as string[], matches, mode };
}

export interface GroundingContext {
  sources: GroundingSource[];
  chunks: { source: GroundingSource; content: string }[];
  warnings: RagWarning[];
  stats: { documents: number; chunks: number; matchedChunks: number; skippedUnverified: number; glossarySets: number; coverage: number | null };
  /** sha256 of the chosen chunks (ids + text): part of the preview cache key, so changed sources never reuse an old preview. */
  fingerprint: string;
}

/**
 * The selection's chunks, ranked by relevance to the course (keywords, plus the query vector when `useVectors`), cut to the
 * prompt budget, labelled S1..Sn, with the deterministic warnings. An empty `chunks` means nothing verified matched.
 */
export async function resolveGrounding(
  course: CourseForGeneration,
  selection: KnowledgeSelection,
  options: { language: 'ka' | 'en'; focus?: string; useVectors: boolean }
): Promise<GroundingContext> {
  const [index, folders] = await Promise.all([getKnowledgeIndex(), prisma.knowledgeFolder.findMany({ select: { id: true, parentId: true, slug: true } })]);
  const uncategorizedId = folders.find((f) => f.slug === DEFAULT_FOLDER_SLUG)?.id ?? null;
  const folderIds = folderSubtreeIds(selection.folderIds, folders);
  // A picked name may have passed to a newer version that still waits for its check: the verified version behind it is used.
  const requested = (await resolveSources(selection.knowledgeSourceIds.map((sourceKey) => ({ sourceKey, documentId: null })))).statuses;
  const keys = [...new Set(requested.map((s) => s.servedBy ?? s.sourceKey))];
  // Both names: a cached index may still list the serving version under the name it had before the rename.
  const found = filterEntries(index.entries, { folderIds, sourceKeys: [...new Set([...keys, ...selection.knowledgeSourceIds])] }, { uncategorizedId });
  const { statuses, liveRows } = await resolveSources(found.map((e) => ({ sourceKey: e.sourceFilename, documentId: e.documentId })));
  const matched = found.filter((e) => liveRows.has(e.documentId));
  const pendingReplacement = new Set(statuses.flatMap((s) => (s.state === 'pending_replacement' ? [s.servedBy] : []))).size;

  // Metadata of every picked document, verified or not: glossary sets are told apart, the unverified ones are counted as skipped.
  const hubIds = new Set(folders.filter((f) => HUB_FOLDER_SLUGS.has(f.slug)).map((f) => f.id));
  const picked = folderIds.length || keys.length
    ? await prisma.cdcKnowledgeDocument.findMany({
      where: {
        chunkIndex: 0,
        OR: [
          ...(folderIds.length ? [{ folderId: { in: folderIds } }] : []),
          ...(uncategorizedId && folderIds.includes(uncategorizedId) ? [{ folderId: null }] : []),
          ...(keys.length ? [{ sourceFilename: { in: keys } }] : []),
        ],
      },
      select: { sourceFilename: true, title: true, sourceType: true, folderId: true, canonicalKey: true },
    })
    : [];
  const usedKeys = new Set(statuses.flatMap((s) => (s.servedBy && s.state !== 'replaced' ? [s.servedBy] : [])));
  // Other versions of a used document are not "skipped": a waiting one has its own warning, an older one is history.
  const usedFamilies = new Set(picked.flatMap((p) => (p.canonicalKey && usedKeys.has(p.sourceFilename) ? [p.canonicalKey] : [])));
  const known = new Set(picked.map((p) => p.sourceFilename));
  const skippedUnverified =
    picked.filter((p) => !usedKeys.has(p.sourceFilename) && !(p.canonicalKey && usedFamilies.has(p.canonicalKey)) && !(p.folderId && hubIds.has(p.folderId))).length +
    keys.filter((k) => !known.has(k)).length;
  const glossaryKeys = new Set(picked.filter((p) => isGlossaryDocument(p)).map((p) => p.sourceFilename));

  const query = courseQuery(course, options.focus);
  const vector = options.useVectors && matched.length ? await embedQuery(query) : null;
  const positions = new Map(index.entries.map((e, i) => [e, i]));
  const ranked = rankEntries(matched, { terms: topicTerms(query), vector }, { topK: matched.length, minScore: 0 })
    .map((hit) => ({ entry: hit.entry, score: hit.score, position: positions.get(hit.entry) ?? 0 }));
  const { chosen, truncated } = selectGroundingChunks(ranked);
  const sources = labelSources(chosen.map((c) => ({ entry: c.entry, glossary: glossaryKeys.has(c.entry.sourceFilename) || isGlossaryDocument(c.entry) })));
  const chunks = chosen.map((c, i) => ({ source: sources[i], content: c.entry.content }));

  const coverage = coverageShare(topicTerms(`${course.title}\n${course.description}`), matched);
  const warnings: RagWarning[] = [];
  if (skippedUnverified > 0) warnings.push({ code: 'SKIPPED_UNVERIFIED', count: skippedUnverified });
  if (pendingReplacement > 0) warnings.push({ code: 'PENDING_REPLACEMENT', count: pendingReplacement });
  const locale = localeWarning(options.language, scriptShare(chunks.map((c) => c.content)));
  if (locale) warnings.push(locale);
  if (matched.length > 0 && coverage !== null && coverage < LOW_COVERAGE) warnings.push({ code: 'LOW_COVERAGE', share: coverage });
  if (truncated) warnings.push({ code: 'TRUNCATED', count: matched.length - chosen.length });

  const fingerprint = crypto.createHash('sha256').update(chunks.map((c) => `${c.source.documentId}:${c.source.chunkId ?? ''}:${c.content}`).join('\u0000')).digest('hex');
  return {
    sources,
    chunks,
    warnings,
    stats: {
      documents: new Set(matched.map((e) => e.sourceFilename)).size,
      chunks: chosen.length,
      matchedChunks: matched.length,
      skippedUnverified,
      glossarySets: new Set(sources.filter((s) => s.kind === 'glossary').map((s) => s.sourceKey)).size,
      coverage,
    },
    fingerprint,
  };
}

/** What the picker shows while the admin chooses: counts and warnings, keywords only (no model, no embedding call). */
export async function checkSelection(course: CourseForGeneration, selection: KnowledgeSelection, language: 'ka' | 'en') {
  const grounding = await resolveGrounding(course, selection, { language, useVectors: false });
  return { ...grounding.stats, warnings: grounding.warnings };
}
