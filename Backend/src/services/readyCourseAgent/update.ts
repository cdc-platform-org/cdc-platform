/**
 * Ready-made course agent - "update with new knowledge": compares an agent-built course with the knowledge hub and
 * re-plans ONLY the modules that are out of date. Never a full rewrite, never live before an admin publishes it.
 * Exports: UpdatePreview, previewRagUpdate, createRagUpdateDraft, prepareRagApply, applyRagUpdateInTx, discardRagUpdate, RagUpdateDiff, PreparedApply.
 *
 *  - previewRagUpdate: which verified documents changed (text hash differs from ragSourceState), which are new in the picked
 *    folders, which were withdrawn (no longer verified, moved, deleted); a module is OUTDATED when its lessons were planned
 *    from a changed / withdrawn document, or when a new document fits it best (term overlap, deterministic).
 *  - createRagUpdateDraft: new and changed documents become new AI-teacher sources, each outdated module is re-planned with
 *    the same number of lessons (the planner's lesson designer prompt, restricted to current sources), and the result is a
 *    DRAFT knowledge version N+1: every item of the live version is copied, only the outdated modules' items are new. The
 *    admin reviews it Before / After in /admin/course-agent/[courseId] (review.ts) like any other proposal.
 *  - applyRagUpdateInTx (inside the publish transaction, publish.ts): lessons are rewritten IN PLACE (same ids, same
 *    positions), so students keep their progress and certificates; retired sources are removed and ragSourceState moves on.
 *    A rewritten lesson whose length is still the agent's estimate gets a new one; a hand-set or real-video length stays.
 *    A rollback of the knowledge version does not rewrite the lessons back.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { isCompanyCourse } from '../courseMentorAgent/companyCourse';
import { callJson, normalizeHeading, normalizeLessonCount } from '../courseMentorAgent/curriculumPlanner';
import { buildModuleLessonsPrompt } from '../courseMentorAgent/prompts/plannerPrompts';
import { clearRetrievalCache, searchCourseChunks } from '../courseMentorAgent/retrieval';
import { isoDate } from '../courseMentorAgent/calendar';
import { CourseBrief, LessonBlueprint, moduleLessonsSchema } from '../courseMentorAgent/types';
import { stemSet } from '../knowledgeBase/textTerms';
import { LEGACY_FIXED_LESSON_SECONDS, PLANNER_LESSON_LENGTH } from '../learning/lessonDuration';
import { ingestDocuments, lessonText, loadStudioTools, moduleItem } from './build';
import { moduleLessonSeconds } from './lessonDurations';
import { loadVerifiedDocuments, VerifiedDocument } from './ragSources';
import { matchStudioLinks } from './studioLinks';
import { RagSourceState, readSourceState, ReadyCourseError } from './types';

const MAX_EXCERPTS = 8;
const EXCERPT_CHARS = 1400;

export interface UpdatePreview {
  changed: { key: string; title: string }[];
  added: { key: string; title: string; modulePosition: number | null }[];
  removed: { key: string; title: string }[];
  outdatedModules: { position: number; title: string; reasons: string[] }[];
  upToDate: boolean;
  openDraftVersionId: string | null;
}

/** Stored in CourseKnowledgeVersion.diff of a RAG_UPDATE draft next to the usual added / updated / expired / unchanged. */
export interface RagUpdateDiff {
  added: string[];
  updated: string[];
  expired: string[];
  unchanged: number;
  rag: {
    nextState: RagSourceState;
    retireMentorDocumentIds: string[];
    newMentorDocumentIds: string[];
    changed: string[];
    added: string[];
    removed: string[];
    // The re-planned lessons per module key. Kept here, not in the item payload: an admin edit of a draft item rewrites the payload
    // to its title / summary / details only (courseKnowledge/review.ts), and those edited texts become the module's title and summary.
    modules: Record<string, { lessons: LessonBlueprint[]; chunkIds: string[][] }>;
  };
}

type ModuleWithLessons = Awaited<ReturnType<typeof loadModules>>[number];

async function loadContext(courseId: string) {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId } });
  if (!config?.mentorCourseId || !config.ragBuildStatus) throw new ReadyCourseError(404, 'This course was not built by the ready-made course agent.');
  if (config.ragBuildStatus !== 'READY') throw new ReadyCourseError(409, 'The course build has not finished.', 'NOT_READY');
  return { config, mentorCourseId: config.mentorCourseId, state: readSourceState(config.ragSourceState) };
}

function loadModules(mentorCourseId: string) {
  return prisma.mentorModule.findMany({ where: { courseId: mentorCourseId }, orderBy: { position: 'asc' }, include: { lessons: { orderBy: { position: 'asc' } } } });
}

/** Pure: the module whose words overlap a document most, or null when none shares a single term. */
export function bestModuleFor(docText: string, modules: readonly { position: number; title: string; summary: string; lessons: { title: string; topics: string[] }[] }[]): number | null {
  const docStems = stemSet(docText.slice(0, 6000));
  let best: { position: number; score: number } | null = null;
  for (const m of modules) {
    const terms = stemSet([m.title, m.summary, ...m.lessons.flatMap((l) => [l.title, ...l.topics])].join('\n'));
    let score = 0;
    for (const t of terms) if (docStems.has(t)) score += 1;
    if (score > 0 && (!best || score > best.score)) best = { position: m.position, score };
  }
  return best?.position ?? null;
}

/** Pure: the change set between what the course was built from and the verified documents of today. */
export function compareSources(state: RagSourceState, docs: readonly VerifiedDocument[]) {
  const current = new Map(docs.map((d) => [d.sourceFilename, d]));
  const changed = docs.filter((d) => state[d.sourceFilename] && state[d.sourceFilename].hash !== d.hash);
  const added = docs.filter((d) => !state[d.sourceFilename]);
  const removed = Object.entries(state).filter(([key]) => !current.has(key)).map(([key, v]) => ({ key, title: v.title, mentorDocumentId: v.mentorDocumentId }));
  return { changed, added, removed };
}

async function analyse(courseId: string) {
  const ctx = await loadContext(courseId);
  const docs = await loadVerifiedDocuments({ folderIds: ctx.config.ragFolderIds, sourceKeys: ctx.config.ragSourceKeys });
  const { changed, added, removed } = compareSources(ctx.state, docs);
  const modules = await loadModules(ctx.mentorCourseId);
  const chunkIds = [...new Set(modules.flatMap((m) => m.lessons.flatMap((l) => l.sourceChunkIds)))];
  const chunks = chunkIds.length ? await prisma.mentorSourceChunk.findMany({ where: { id: { in: chunkIds } }, select: { id: true, documentId: true } }) : [];
  const docOfChunk = new Map(chunks.map((c) => [c.id, c.documentId]));
  const outdatedDocIds = new Map<string, string>();
  for (const d of changed) outdatedDocIds.set(ctx.state[d.sourceFilename].mentorDocumentId, `changed: ${d.title}`);
  for (const r of removed) outdatedDocIds.set(r.mentorDocumentId, `withdrawn: ${r.title}`);

  const reasons = new Map<number, Set<string>>();
  const note = (position: number, reason: string) => reasons.set(position, new Set([...(reasons.get(position) ?? []), reason]));
  for (const m of modules) {
    for (const l of m.lessons) for (const id of l.sourceChunkIds) {
      const reason = outdatedDocIds.get(docOfChunk.get(id) ?? '');
      if (reason) note(m.position, reason);
    }
  }
  const addedWithModule = added.map((d) => ({ doc: d, modulePosition: bestModuleFor(`${d.title}\n${d.text}`, modules) }));
  for (const a of addedWithModule) if (a.modulePosition) note(a.modulePosition, `new: ${a.doc.title}`);

  const openDraft = await prisma.courseKnowledgeVersion.findFirst({ where: { courseId, status: 'DRAFT', generatedBy: 'RAG_UPDATE' }, select: { id: true } });
  const preview: UpdatePreview = {
    changed: changed.map((d) => ({ key: d.sourceFilename, title: d.title })),
    added: addedWithModule.map((a) => ({ key: a.doc.sourceFilename, title: a.doc.title, modulePosition: a.modulePosition })),
    removed: removed.map((r) => ({ key: r.key, title: r.title })),
    outdatedModules: modules.filter((m) => reasons.has(m.position)).map((m) => ({ position: m.position, title: m.title, reasons: [...reasons.get(m.position)!] })),
    upToDate: changed.length === 0 && added.length === 0 && removed.length === 0,
    openDraftVersionId: openDraft?.id ?? null,
  };
  return { ...ctx, modules, changed, added, removed, preview };
}

export async function previewRagUpdate(courseId: string): Promise<UpdatePreview> {
  return (await analyse(courseId)).preview;
}

export async function createRagUpdateDraft(courseId: string): Promise<{ versionId: string; preview: UpdatePreview }> {
  const a = await analyse(courseId);
  if (a.preview.openDraftVersionId) throw new ReadyCourseError(409, 'An update proposal is already waiting for a decision: publish or reject it first.', 'DRAFT_OPEN');
  if (a.preview.upToDate) throw new ReadyCourseError(409, 'The course already matches its verified knowledge.', 'UP_TO_DATE');

  // Withdrawing everything is not an update: an empty source list would make the search below unfiltered (all old sources).
  if (a.changed.length + a.added.length === 0 && Object.keys(a.state).length === a.removed.length) {
    throw new ReadyCourseError(409, 'No verified knowledge is left in the picked folders and documents.', 'NO_SOURCES_LEFT');
  }
  // Every source document created here is collected as it is made, so a failure part-way leaves none behind.
  const newMentorDocumentIds: string[] = [];
  try {
    // New and changed documents become sources now (the old text of a changed one stays until the update is published).
    const fresh = await ingestDocuments(a.mentorCourseId, [...a.changed, ...a.added], newMentorDocumentIds);
    clearRetrievalCache(a.mentorCourseId);
    const retire = [...a.changed.filter((d) => fresh[d.sourceFilename]).map((d) => a.state[d.sourceFilename].mentorDocumentId), ...a.removed.map((r) => r.mentorDocumentId)];
    const nextState: RagSourceState = { ...a.state, ...fresh };
    for (const r of a.removed) delete nextState[r.key];
    // Searches see only what stays: the untouched documents and the fresh ones.
    const allowedDocIds = Object.values(nextState).map((v) => v.mentorDocumentId);
    if (allowedDocIds.length === 0) throw new ReadyCourseError(409, 'None of the verified documents could be read.', 'NO_SOURCES_LEFT');

    const mentor = await prisma.mentorCourse.findUniqueOrThrow({ where: { id: a.mentorCourseId } });
    const brief: CourseBrief = {
      title: mentor.title, audience: mentor.audience, goals: mentor.goals, instructions: mentor.instructions, teachingLocale: mentor.teachingLocale,
      minutesPerLesson: mentor.minutesPerLesson, lessonLength: PLANNER_LESSON_LENGTH, taskTypes: mentor.taskTypes, totalLessons: a.modules.reduce((n, m) => n + m.lessons.length, 0),
      startDate: isoDate(mentor.startDate), endDate: isoDate(mentor.endDate),
    };
    const outdated = new Set(a.preview.outdatedModules.map((m) => m.position));
    const replanned = new Map<number, { lessons: LessonBlueprint[]; chunkIds: string[][] }>();
    for (const [mi, mod] of a.modules.entries()) {
      if (!outdated.has(mod.position)) continue;
      replanned.set(mod.position, await replanModule(a.mentorCourseId, brief, a.modules, mi, allowedDocIds));
    }

    const live = a.config.activeKnowledgeVersionId
      ? await prisma.courseKnowledgeVersion.findUnique({ where: { id: a.config.activeKnowledgeVersionId }, include: { items: true } })
      : null;
    const keptItems = (live?.items ?? []).filter((i) => !(i.kind === 'MODULE' && outdated.has(Number(i.stableKey.split(':')[1]))));
    const newItems = a.modules.filter((m) => replanned.has(m.position)).map((m) => moduleItem({ ...m, lessons: replanned.get(m.position)!.lessons }));
    const modulePlans = Object.fromEntries(a.modules.filter((m) => replanned.has(m.position)).map((m) => [`module:${m.position}`, replanned.get(m.position)!]));
    const diff: RagUpdateDiff = {
      added: [], updated: newItems.map((i) => i.stableKey), expired: [], unchanged: keptItems.length,
      rag: { nextState, retireMentorDocumentIds: retire, newMentorDocumentIds: [...newMentorDocumentIds], changed: a.changed.map((d) => d.sourceFilename), added: a.added.map((d) => d.sourceFilename), removed: a.removed.map((r) => r.key), modules: modulePlans },
    };
    const last = await prisma.courseKnowledgeVersion.findFirst({ where: { courseId }, orderBy: { version: 'desc' }, select: { version: true } });
    const version = await prisma.courseKnowledgeVersion.create({
      data: {
        courseId, version: (last?.version ?? 0) + 1, status: 'DRAFT', generatedBy: 'RAG_UPDATE',
        summary: `Update from verified knowledge: ${a.preview.outdatedModules.length} module(s) re-planned (${a.changed.length} changed, ${a.added.length} new, ${a.removed.length} withdrawn document(s)).`,
        diff: diff as unknown as Prisma.InputJsonValue,
        items: {
          create: [
            ...keptItems.map((i) => ({ kind: i.kind, stableKey: i.stableKey, payload: i.payload as Prisma.InputJsonValue, asOfDate: i.asOfDate, expiresAt: i.expiresAt, sourceUrl: i.sourceUrl, confidence: i.confidence, verified: i.verified })),
            ...newItems.map((i) => ({ ...i, payload: i.payload as unknown as Prisma.InputJsonValue })),
          ],
        },
      },
      select: { id: true },
    });
    return { versionId: version.id, preview: a.preview };
  } catch (err) {
    // Nothing half-done stays behind: the fresh sources go again.
    await prisma.mentorSourceDocument.deleteMany({ where: { id: { in: newMentorDocumentIds } } }).catch(() => undefined);
    clearRetrievalCache(a.mentorCourseId);
    throw err;
  }
}

async function replanModule(mentorCourseId: string, brief: CourseBrief, modules: ModuleWithLessons[], mi: number, documentIds: string[]) {
  const mod = modules[mi];
  const count = mod.lessons.length;
  const excerpts = await searchCourseChunks(mentorCourseId, `${mod.title}\n${mod.summary}\n${mod.lessons.map((l) => l.title).join('\n')}`, { limit: MAX_EXCERPTS, documentIds });
  const prompt = buildModuleLessonsPrompt(brief, {
    moduleNumber: mi + 1, moduleCount: modules.length, title: mod.title, summary: mod.summary, skills: [],
    previousModules: modules.slice(0, mi).map((m) => m.title), nextModule: modules[mi + 1]?.title ?? null,
    firstLessonNumber: mod.lessons[0]?.position ?? 1, lessonCount: count, moduleLessonTotal: count, alreadyPlanned: [],
    excerpts: excerpts.map((e) => ({ heading: e.heading, text: e.content.slice(0, EXCERPT_CHARS) })),
  });
  const batch = await callJson(prompt, moduleLessonsSchema, 9000, { azureOnly: await isCompanyCourse(mentorCourseId) });
  const lessons = normalizeLessonCount(batch.lessons, count, mod.title, true);
  const chunkIds = lessons.map((l) => {
    const wanted = new Set(l.sourceHeadings.map(normalizeHeading));
    const ids = excerpts.filter((e) => e.heading && wanted.has(normalizeHeading(e.heading))).map((e) => e.id);
    return ids.length ? ids : excerpts.slice(0, 3).map((e) => e.id);
  });
  return { lessons, chunkIds };
}

function readDiff(value: unknown): RagUpdateDiff | null {
  const d = value as RagUpdateDiff | null;
  return d && d.rag && Array.isArray(d.updated) ? d : null;
}

export interface PreparedApply {
  versionId: string;
  courseId: string;
  mentorCourseId: string;
  tools: Awaited<ReturnType<typeof loadStudioTools>>;
}

/** Read-only checks before publishing a RAG_UPDATE draft (null = not such a draft: nothing to apply). */
export async function prepareRagApply(versionId: string): Promise<PreparedApply | null> {
  const version = await prisma.courseKnowledgeVersion.findUnique({ where: { id: versionId }, select: { generatedBy: true, courseId: true, diff: true } });
  if (!version || version.generatedBy !== 'RAG_UPDATE') return null;
  if (!readDiff(version.diff)) throw new ReadyCourseError(400, 'This update proposal has no change set.');
  const { mentorCourseId } = await loadContext(version.courseId);
  return { versionId, courseId: version.courseId, mentorCourseId, tools: await loadStudioTools() };
}

/**
 * Writes a RAG_UPDATE draft into the course's lessons. Runs inside publishVersion's transaction, after its version and
 * course locks and its DRAFT check (publish.ts), so it happens exactly when the version is published and never for a
 * version a parallel reject closed. Idempotent: running it twice leaves the same lessons.
 */
export async function applyRagUpdateInTx(tx: Prisma.TransactionClient, prepared: PreparedApply): Promise<void> {
  const { courseId, mentorCourseId, tools } = prepared;
  const version = await tx.courseKnowledgeVersion.findUniqueOrThrow({ where: { id: prepared.versionId }, include: { items: true } });
  const diff = readDiff(version.diff)!;
  const modules = await tx.mentorModule.findMany({ where: { courseId: mentorCourseId }, orderBy: { position: 'asc' }, include: { lessons: { orderBy: { position: 'asc' } } } });
  // Lengths as the agent estimated them before and after this update (lessonDurations.ts). A catalog lesson still at its old estimate
  // (or the pre-2026-12-20 fixed 35:00) gets the new one; any other value was set by hand or by a real video and stays.
  const oldSeconds = moduleLessonSeconds(modules);
  const newSeconds = moduleLessonSeconds(modules.map((m) => {
    const planned = diff.updated.includes(`module:${m.position}`) ? diff.rag.modules?.[`module:${m.position}`]?.lessons : undefined;
    return { lessons: m.lessons.map((l, li) => (planned?.[li] ? { kind: planned[li].kind, objectives: planned[li].objectives, topics: planned[li].topics, plan: planned[li] } : l)) };
  }));
  const catalogSeconds = new Map((await tx.lesson.findMany({ where: { section: { courseId } }, select: { id: true, durationSeconds: true } })).map((l) => [l.id, l.durationSeconds]));
  for (const key of diff.updated) {
    const item = version.items.find((i) => i.stableKey === key);
    const mod = modules.find((m) => `module:${m.position}` === key);
    const text = item?.payload as { title?: string; summary?: string } | undefined;
    const plan = diff.rag.modules?.[key];
    if (!mod || !plan) continue;
    const payload = { title: text?.title, summary: text?.summary, lessons: plan.lessons, chunkIds: plan.chunkIds };
    await tx.mentorModule.update({ where: { id: mod.id }, data: { title: payload.title ?? mod.title, summary: payload.summary ?? mod.summary } });
    for (const [li, lesson] of mod.lessons.entries()) {
      const blueprint = payload.lessons[li];
      if (!blueprint) continue;
      const { kind, title, objectives, topics, ...plan } = blueprint;
      const links = matchStudioLinks(lessonText({ title, topics, objectives }), tools);
      await tx.mentorLesson.update({
        where: { id: lesson.id },
        data: { kind, title, objectives, topics, plan: { ...plan, workspaceLinks: links } as unknown as Prisma.InputJsonValue, sourceChunkIds: payload.chunkIds?.[li] ?? [], teacherEdited: false },
      });
      if (lesson.catalogLessonId) {
        const mi = modules.indexOf(mod);
        const current = catalogSeconds.get(lesson.catalogLessonId);
        const agentSet = current === oldSeconds[mi][li] || current === LEGACY_FIXED_LESSON_SECONDS;
        await tx.lesson.updateMany({
          where: { id: lesson.catalogLessonId, section: { courseId } },
          data: { title, titleEn: title, resources: links.map((l) => l.url), assignmentPrompt: plan.homework?.description ?? null, ...(agentSet ? { durationSeconds: newSeconds[mi][li] } : {}) },
        });
      }
    }
    const firstCatalog = mod.lessons.find((l) => l.catalogLessonId)?.catalogLessonId;
    if (firstCatalog) {
      const lesson = await tx.lesson.findFirst({ where: { id: firstCatalog, section: { courseId } }, select: { sectionId: true } });
      if (lesson) await tx.courseSection.update({ where: { id: lesson.sectionId }, data: { title: payload.title ?? mod.title, titleEn: payload.title ?? mod.title } });
    }
  }
  if (diff.rag.retireMentorDocumentIds.length) await tx.mentorSourceDocument.deleteMany({ where: { courseId: mentorCourseId, id: { in: diff.rag.retireMentorDocumentIds } } });
  await tx.courseAgentConfig.update({ where: { courseId }, data: { ragSourceState: diff.rag.nextState as unknown as Prisma.InputJsonValue, ragSyncedAt: new Date() } });
  const titles = (await tx.mentorModule.findMany({ where: { courseId: mentorCourseId }, orderBy: { position: 'asc' }, select: { title: true } })).map((m) => m.title);
  await tx.exam.updateMany({ where: { courseId }, data: { aiPromptContext: `Ask only about what this course teaches: ${titles.join('; ')}. The course was built from verified sources; do not test outside knowledge.`.slice(0, 2000) } });
}

/** A rejected update leaves no new sources behind (the old ones were never removed). */
export async function discardRagUpdate(versionId: string): Promise<void> {
  const version = await prisma.courseKnowledgeVersion.findUnique({ where: { id: versionId }, select: { generatedBy: true, diff: true, courseId: true } });
  if (!version || version.generatedBy !== 'RAG_UPDATE') return;
  const diff = readDiff(version.diff);
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId: version.courseId }, select: { mentorCourseId: true } });
  if (!diff || !config?.mentorCourseId) return;
  await prisma.mentorSourceDocument.deleteMany({ where: { courseId: config.mentorCourseId, id: { in: diff.rag.newMentorDocumentIds } } });
  clearRetrievalCache(config.mentorCourseId);
}
