/**
 * Book Studio — Bible storage, versioning, lock/stale logic (plan §9C.3).
 * Exports: BibleLockedError, BibleConflictError, getOrCreateBible, saveBible, lockBiblePart, unlockBiblePart,
 *          listBibleVersions, getBibleVersion, changedLockedParts.
 *
 * Rules enforced here (in code, not in prompts):
 *  - every save = a new immutable StudioBibleVersion + content hash; saving identical content is a no-op (no version churn);
 *  - optimistic concurrency: the caller passes the version it edited, a stale editor gets BibleConflictError (409);
 *  - a locked part (`visual`, `character:<id>`) cannot be changed by a save — only an explicit unlock, which records the part
 *    in `staleParts` so downstream modules rebuild only what depended on it;
 *  - project language and id inside the Bible must match the project (the language is locked after the outline gate).
 */
import { prisma } from '../../../lib/prisma';
import { Bible, bibleSchema, emptyBible, LOCKABLE_PART } from '../../../schemas/bookStudioBible';
import { canonicalJson, contentHash } from './canonical';
import { writeAudit } from '../projects';

export class BibleLockedError extends Error {
  readonly status = 409;
  constructor(readonly parts: string[]) {
    super(`These parts are locked and cannot be changed: ${parts.join(', ')}. Unlock them first (this marks dependent assets stale).`);
  }
}
export class BibleConflictError extends Error {
  readonly status = 409;
  constructor(readonly currentVersion: number) {
    super(`The Bible changed (now version ${currentVersion}). Reload and re-apply your edit.`);
  }
}
export class BibleInputError extends Error {
  readonly status = 400;
}

const asStrings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Which currently-locked parts differ between two Bibles. */
export function changedLockedParts(before: Bible, after: Bible, locked: string[]): string[] {
  const changed: string[] = [];
  for (const part of locked) {
    if (part === 'visual') {
      if (canonicalJson(before.visual) !== canonicalJson(after.visual)) changed.push(part);
    } else if (part.startsWith('character:')) {
      const id = part.slice('character:'.length);
      const a = before.characters.find((c) => c.id === id);
      const b = after.characters.find((c) => c.id === id);
      // a locked character may not vanish, and its look (physical, wardrobe, visualRef) is frozen; its story fields stay editable
      if (!a) continue;
      if (!b || canonicalJson([a.physical, a.wardrobe, a.visualRef]) !== canonicalJson([b.physical, b.wardrobe, b.visualRef])) changed.push(part);
    }
  }
  return changed;
}

export async function getOrCreateBible(projectId: string) {
  const existing = await prisma.studioBible.findUnique({ where: { projectId } });
  if (existing) return existing;
  const project = await prisma.studioProject.findUnique({ where: { id: projectId }, select: { id: true, language: true, genre: true, createdById: true } });
  if (!project) throw Object.assign(new Error('Studio project not found.'), { status: 404 });
  const json = emptyBible(project.id, project.language, project.genre);
  const hash = contentHash(json);
  return prisma.$transaction(async (tx) => {
    const row = await tx.studioBible.create({ data: { projectId, version: 1, contentHash: hash, json } });
    await tx.studioBibleVersion.create({ data: { projectId, version: 1, contentHash: hash, json, note: 'created', createdById: project.createdById } });
    return row;
  });
}

export async function saveBible(projectId: string, input: unknown, opts: { adminId: string; expectedVersion: number; note?: string }) {
  const parsed = bibleSchema.safeParse(input);
  if (!parsed.success) throw Object.assign(new BibleInputError('Invalid Bible.'), { issues: parsed.error.issues });
  const next = parsed.data;
  const current = await getOrCreateBible(projectId);
  const project = await prisma.studioProject.findUniqueOrThrow({ where: { id: projectId }, select: { language: true } });
  if (next.meta.projectId !== projectId) throw new BibleInputError('meta.projectId does not match this project.');
  if (next.meta.language !== project.language) throw new BibleInputError('The project language cannot be changed through the Bible.');

  const before = bibleSchema.parse(current.json);
  const nextHash = contentHash(next);
  if (nextHash === current.contentHash) return { bible: current, changed: false };
  if (current.version !== opts.expectedVersion) throw new BibleConflictError(current.version);

  const violated = changedLockedParts(before, next, asStrings(current.lockedParts));
  if (violated.length) throw new BibleLockedError(violated);

  const version = current.version + 1;
  const row = await prisma.$transaction(async (tx) => {
    // updateMany with the version in the filter is the real concurrency guard (two saves from the same version: one wins)
    const res = await tx.studioBible.updateMany({ where: { projectId, version: current.version }, data: { version, contentHash: nextHash, json: next } });
    if (res.count !== 1) throw new BibleConflictError(current.version);
    await tx.studioBibleVersion.create({ data: { projectId, version, contentHash: nextHash, json: next, note: opts.note?.slice(0, 200), createdById: opts.adminId } });
    return tx.studioBible.findUniqueOrThrow({ where: { projectId } });
  });
  return { bible: row, changed: true };
}

export async function lockBiblePart(projectId: string, part: string, adminId: string) {
  if (!LOCKABLE_PART.test(part)) throw new BibleInputError('Lockable parts are "visual" and "character:<id>".');
  const row = await getOrCreateBible(projectId);
  const json = bibleSchema.parse(row.json);
  if (part.startsWith('character:') && !json.characters.some((c) => `character:${c.id}` === part)) throw new BibleInputError('No such character.');
  const locked = new Set(asStrings(row.lockedParts));
  locked.add(part);
  const stale = asStrings(row.staleParts).filter((p) => p !== part); // locking = the part's assets are current again
  const updated = await prisma.studioBible.update({ where: { projectId }, data: { lockedParts: [...locked].sort(), staleParts: stale } });
  await writeAudit(adminId, 'bible.lock', projectId, { part });
  return updated;
}

/** Unlocking marks the part stale: every asset built from it must be rebuilt (plan §9C.3 rule 2). */
export async function unlockBiblePart(projectId: string, part: string, adminId: string) {
  const row = await getOrCreateBible(projectId);
  const locked = asStrings(row.lockedParts);
  if (!locked.includes(part)) throw new BibleInputError('That part is not locked.');
  const stale = new Set(asStrings(row.staleParts));
  stale.add(part);
  const updated = await prisma.studioBible.update({
    where: { projectId },
    data: { lockedParts: locked.filter((p) => p !== part), staleParts: [...stale].sort() },
  });
  await writeAudit(adminId, 'bible.unlock', projectId, { part, staleParts: [...stale] });
  return updated;
}

export function listBibleVersions(projectId: string) {
  return prisma.studioBibleVersion.findMany({ where: { projectId }, orderBy: { version: 'desc' }, select: { version: true, contentHash: true, note: true, createdById: true, createdAt: true } });
}
export function getBibleVersion(projectId: string, version: number) {
  return prisma.studioBibleVersion.findUnique({ where: { projectId_version: { projectId, version } } });
}
