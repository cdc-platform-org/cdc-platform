/**
 * Book Studio — projects, audit log and spend summaries (the A0 data the admin console shows).
 * Exports: createStudioProject, listStudioProjects, getStudioProject, setStudioProjectStatus, writeAudit,
 * getSpendSummary, listCostEvents.
 *
 * Bible, manuscript and asset tables arrive with Phase A1+; a project here is the shell every module attaches to.
 */
import type { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { createStudioProjectSchema } from '../../schemas/bookStudio';
import { defaultProjectCapUsd, getStudioSettings } from './settings';
import { STUDIO_MODULE_KEYS, StudioModuleKey } from './modules';
import { startOfUtcDay, startOfUtcMonth } from './cost/costGuard';

export async function writeAudit(actorId: string, action: string, projectId: string | null, detail: Record<string, unknown> = {}) {
  await prisma.studioAuditLog.create({ data: { actorId, action, projectId, detail: detail as Prisma.InputJsonValue } });
}

/** Whole-project default (plan §9H): the language's Book Engine cap plus the cap of every OTHER selected module. */
function defaultSpendCap(settings: Awaited<ReturnType<typeof getStudioSettings>>, language: 'EN' | 'KA', modules: StudioModuleKey[]): number {
  const others = modules.filter((m) => m !== 'book-engine').reduce((sum, m) => sum + settings.modules[m].capUsd, 0);
  return defaultProjectCapUsd(settings, language) + others;
}

export async function createStudioProject(actorId: string, input: z.infer<typeof createStudioProjectSchema>) {
  const settings = await getStudioSettings();
  const project = await prisma.studioProject.create({
    data: {
      createdById: actorId,
      title: input.title,
      genre: input.genre,
      language: input.language,
      trimPreset: input.trimPreset,
      paperType: input.paperType,
      bleed: input.bleed,
      modules: input.modules,
      spendCapUsd: input.spendCapUsd ?? defaultSpendCap(settings, input.language, input.modules),
    },
  });
  await writeAudit(actorId, 'project.create', project.id, { language: project.language, spendCapUsd: project.spendCapUsd });
  return project;
}

export function listStudioProjects(take = 100) {
  return prisma.studioProject.findMany({ orderBy: { createdAt: 'desc' }, take });
}

export async function getStudioProject(id: string) {
  const project = await prisma.studioProject.findUnique({ where: { id } });
  if (!project) return null;
  const spendByModule = await spendPerModule(id);
  return { ...project, spendByModule, spentUsd: Object.values(spendByModule).reduce((a, b) => a + b, 0) };
}

export async function setStudioProjectStatus(actorId: string, id: string, status: 'DRAFT' | 'ACTIVE' | 'PAUSED_BUDGET' | 'ARCHIVED') {
  const updated = await prisma.studioProject.update({ where: { id }, data: { status } });
  await writeAudit(actorId, 'project.status', id, { status });
  return updated;
}

async function spendPerModule(projectId: string): Promise<Record<StudioModuleKey, number>> {
  const out = Object.fromEntries(STUDIO_MODULE_KEYS.map((k) => [k, 0])) as Record<StudioModuleKey, number>;
  const rows = await prisma.studioCostEvent.findMany({
    where: { projectId, status: { in: ['RESERVED', 'SETTLED'] } },
    select: { module: true, estimatedUsd: true, actualUsd: true },
  });
  for (const r of rows) if (r.module in out) out[r.module as StudioModuleKey] += r.actualUsd ?? r.estimatedUsd;
  return out;
}

/** Studio-wide spend for the Costs tab: today and this month (UTC), RESERVED + SETTLED. */
export async function getSpendSummary(now = new Date()) {
  const sumSince = async (since: Date) => {
    const rows = await prisma.studioCostEvent.findMany({
      where: { status: { in: ['RESERVED', 'SETTLED'] }, createdAt: { gte: since } },
      select: { estimatedUsd: true, actualUsd: true },
    });
    return rows.reduce((s, r) => s + (r.actualUsd ?? r.estimatedUsd), 0);
  };
  const [todayUsd, monthUsd] = await Promise.all([sumSince(startOfUtcDay(now)), sumSince(startOfUtcMonth(now))]);
  return { todayUsd, monthUsd };
}

export function listCostEvents(projectId?: string, take = 200) {
  return prisma.studioCostEvent.findMany({ where: projectId ? { projectId } : {}, orderBy: { createdAt: 'desc' }, take });
}
