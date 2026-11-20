/**
 * "My materials" for the Educator Hub: every generated result is stored per
 * teacher (prisma TeacherMaterial) so it can be reopened, edited, duplicated,
 * exported or deleted. Exports: saveTeacherMaterial, listTeacherMaterials,
 * getTeacherMaterial, updateTeacherMaterial, duplicateTeacherMaterial,
 * deleteTeacherMaterial, MATERIAL_TYPES. Routes: routes/educatorHubMaterials.ts.
 * Saving never blocks a generation: a failed save is logged and the
 * generation result is still returned (see saveTeacherMaterialSafe).
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

export const MATERIAL_TYPES = [
  'TEST', 'ESSAY', 'ESSAY_GRADE', 'RUBRIC', 'GRADING', 'SEN', 'LESSON_PLAN', 'BUREAUCRACY', 'PARENT_LETTER',
  'COMPLEX_TASK', 'YEAR_PLAN', 'WORKSHEET', 'JOURNAL_COMMENT',
] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];

const TITLE_MAX = 200;
const clip = (value: string | undefined | null, max: number) => (value ? value.trim().slice(0, max) : null);

export interface SaveMaterialInput {
  type: MaterialType;
  title: string;
  subject?: string | null;
  grade?: string | null;
  body: string;
  content?: unknown;
}

export async function saveTeacherMaterial(userId: string, input: SaveMaterialInput) {
  return prisma.teacherMaterial.create({
    data: {
      userId, type: input.type, title: clip(input.title, TITLE_MAX) || input.type,
      subject: clip(input.subject, 200), grade: clip(input.grade, 50), body: input.body.slice(0, 200_000),
      content: input.content == null ? Prisma.JsonNull : (input.content as Prisma.InputJsonValue),
    },
    select: { id: true },
  });
}

/** For generation routes: never fail the request because the library save failed. */
export async function saveTeacherMaterialSafe(userId: string, input: SaveMaterialInput): Promise<string | null> {
  try {
    return (await saveTeacherMaterial(userId, input)).id;
  } catch (err) {
    console.error('[teacher-materials] save failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function listTeacherMaterials(userId: string, opts: { q?: string; type?: string; take?: number; skip?: number }) {
  const where: Prisma.TeacherMaterialWhereInput = {
    userId,
    ...(opts.type ? { type: opts.type } : {}),
    ...(opts.q ? { OR: [{ title: { contains: opts.q, mode: 'insensitive' } }, { subject: { contains: opts.q, mode: 'insensitive' } }, { body: { contains: opts.q, mode: 'insensitive' } }] } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.teacherMaterial.findMany({
      where, orderBy: { updatedAt: 'desc' }, take: Math.min(opts.take ?? 30, 100), skip: opts.skip ?? 0,
      select: { id: true, type: true, title: true, subject: true, grade: true, createdAt: true, updatedAt: true },
    }),
    prisma.teacherMaterial.count({ where }),
  ]);
  return { items, total };
}

export async function getTeacherMaterial(userId: string, id: string) {
  return prisma.teacherMaterial.findFirst({ where: { id, userId } });
}

export async function updateTeacherMaterial(userId: string, id: string, patch: { title?: string; body?: string; content?: unknown }) {
  const result = await prisma.teacherMaterial.updateMany({
    where: { id, userId },
    data: { ...(patch.title !== undefined ? { title: clip(patch.title, TITLE_MAX) || 'Untitled' } : {}), ...(patch.body !== undefined ? { body: patch.body.slice(0, 200_000) } : {}), ...(patch.content !== undefined ? { content: patch.content === null ? Prisma.JsonNull : patch.content as Prisma.InputJsonValue } : {}) },
  });
  return result.count === 1 ? getTeacherMaterial(userId, id) : null;
}

export async function duplicateTeacherMaterial(userId: string, id: string, copySuffix: string) {
  const source = await getTeacherMaterial(userId, id);
  if (!source) return null;
  return prisma.teacherMaterial.create({
    data: {
      userId, type: source.type, title: `${source.title} ${copySuffix}`.slice(0, TITLE_MAX), subject: source.subject, grade: source.grade,
      body: source.body, content: source.content === null ? Prisma.JsonNull : (source.content as Prisma.InputJsonValue),
    },
  });
}

export async function deleteTeacherMaterial(userId: string, id: string) {
  return (await prisma.teacherMaterial.deleteMany({ where: { id, userId } })).count === 1;
}
