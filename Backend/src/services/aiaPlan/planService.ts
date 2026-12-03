/**
 * Aia personal learning plans - saving the plan Aia builds with a student, its progress, pause/resume
 * and the conversation history (tables aia_learning_plans / aia_plan_modules / aia_chat_messages).
 * Exports: PlanError, PlanView, getCurrentPlan, createPlan, syncPlan, setModuleCompleted, pausePlan,
 *          resumePlan, archiveCurrentPlan, listPlanHistory, appendLines, moduleMessages,
 *          assertModuleOwned, saveModuleExchange.
 *
 * Rules that hold for every function here:
 *  - the caller's userId is part of EVERY query; a plan or module of someone else is simply "not found"
 *    (404, never 403), so ids reveal nothing;
 *  - the canvas is validated by the same schema the model's answer uses (aiaDemo/canvas.ts) and the schedule,
 *    duration and package are recomputed here by computePlan - nothing a client sends is trusted as a result;
 *  - one OPEN plan (ACTIVE or PAUSED) per user, enforced by a partial unique index; saving a plan while one is
 *    open is a 409 PLAN_EXISTS (it is archived first, on purpose, after the student confirmed);
 *  - every write targets the plan by id (the one the page shows), never "whatever is current": a second window
 *    that archived or replaced it gets a 404 instead of overwriting the newer plan;
 *  - writes that depend on the plan's state take a row lock on it and re-read under it (lockPlan);
 *  - progress is computed on the server: progressPercent = completed modules / modules.
 */
import { Prisma, AiaModuleStatus, AiaPlanStatus, AiaDiagnosticMode, AiaPackage } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Canvas, PublicCanvas, PublicModule, canvasSchema, computePlan, toPublicCanvas } from '../aiaDemo/canvas';
import { getKnowledgeIndex, officialInstallUrlFor } from '../knowledgeBase';

export class PlanError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'PlanError';
  }
}

const notFound = () => new PlanError('No such plan or module.', 404, 'NOT_FOUND');
const MAX_MESSAGES_PER_PLAN = 500;
const MAX_ARCHIVED_PLANS = 20;
const RESTORED_LINES = 40;
const PACKAGE: Record<string, AiaPackage> = { payg7: 'PAYG7', payg14: 'PAYG14', monthly: 'MONTHLY' };

type Tx = Prisma.TransactionClient;
type PlanRow = Prisma.AiaLearningPlanGetPayload<{ include: { modules: true } }>;

export interface PlanLine {
  role: 'aia' | 'guest';
  text: string;
}

export interface PlanView {
  plan: {
    id: string;
    status: AiaPlanStatus;
    teachingLanguage: string;
    progressPercent: number;
    pausedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
    lastActivityAt: Date;
  };
  /** The same shape the stage page renders; module ids are the real ones and carry their status. */
  canvas: Omit<PublicCanvas, 'modules'> & { modules: Array<PublicModule & { status: AiaModuleStatus; completedAt: Date | null }> };
  messages: Array<{ id: string; role: 'aia' | 'guest'; text: string; createdAt: Date }>;
}

// ---------- reading ----------

function canvasOf(plan: PlanRow): Canvas {
  const summary = Array.isArray(plan.diagnosticSummary) ? (plan.diagnosticSummary as Canvas['diagnostic']) : [];
  return {
    diagnosticMode: plan.diagnosticMode ? (plan.diagnosticMode.toLowerCase() as 'thorough' | 'light') : null,
    diagnostic: summary,
    profile: { goal: plan.goal, adjacentTool: plan.adjacentTool, daysPerWeek: plan.weeklyDays, minutesPerSession: plan.sessionMinutes },
    modules: plan.modules.map((m) => {
      const r = (m.resources ?? {}) as { kind?: 'video' | 'text'; title?: string; toolKey?: string | null };
      return { title: m.title, minutes: m.minutes, resource: { kind: r.kind === 'video' ? 'video' : 'text', title: r.title ?? '' }, toolKey: (r.toolKey ?? null) as Canvas['modules'][number]['toolKey'], practice: m.practicalTask };
    }),
    showFinale: plan.showFinale,
  };
}

async function viewOf(plan: PlanRow): Promise<PlanView> {
  const messages = await prisma.aiaChatMessage.findMany({ where: { planId: plan.id, moduleId: null }, orderBy: { createdAt: 'desc' }, take: RESTORED_LINES });
  // Whatever is stored is re-checked by the same schema the model's answer goes through; install URLs are derived, never stored.
  const checked = canvasSchema.safeParse(canvasOf(plan));
  await getKnowledgeIndex().catch(() => null); // warm the cache so a verified official install page can replace the built-in link
  const publicCanvas = toPublicCanvas(checked.success ? checked.data : canvasOf(plan), officialInstallUrlFor);
  return {
    plan: { id: plan.id, status: plan.status, teachingLanguage: plan.teachingLanguage, progressPercent: plan.progressPercent, pausedAt: plan.pausedAt, completedAt: plan.completedAt, createdAt: plan.createdAt, lastActivityAt: plan.lastActivityAt },
    canvas: { ...publicCanvas, modules: publicCanvas.modules.map((m, i) => ({ ...m, id: plan.modules[i].id, status: plan.modules[i].status, completedAt: plan.modules[i].completedAt })) },
    messages: messages.reverse().map((m) => ({ id: m.id, role: m.role === 'AIA' ? 'aia' : 'guest', text: m.content, createdAt: m.createdAt })),
  };
}

const withModules = { include: { modules: { orderBy: { orderIndex: 'asc' as const } } } };

async function currentRow(userId: string): Promise<PlanRow | null> {
  return prisma.aiaLearningPlan.findFirst({ where: { userId, status: { not: 'ARCHIVED' } }, orderBy: { createdAt: 'desc' }, ...withModules });
}

/** The latest plan that is not archived (ACTIVE, PAUSED, or COMPLETED until a new diagnostic archives it). */
export async function getCurrentPlan(userId: string): Promise<PlanView | null> {
  const row = await currentRow(userId);
  return row ? viewOf(row) : null;
}

export async function listPlanHistory(userId: string) {
  const rows = await prisma.aiaLearningPlan.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, goal: true, status: true, progressPercent: true, teachingLanguage: true, createdAt: true, completedAt: true } });
  return rows;
}

// ---------- writing ----------

function planFields(canvas: Canvas, language: string) {
  if (canvas.modules.length === 0) throw new PlanError('A plan needs at least one module.', 400, 'NO_MODULES');
  // The schedule (days per week, minutes per session) is what the duration, the module days and the package are computed from.
  const computed = computePlan(canvas);
  if (!computed) throw new PlanError('A plan needs the free days per week and the minutes per session.', 400, 'NO_SCHEDULE');
  return {
    teachingLanguage: language,
    goal: canvas.profile?.goal ?? null,
    adjacentTool: canvas.profile?.adjacentTool ?? null,
    diagnosticMode: (canvas.diagnosticMode ? (canvas.diagnosticMode.toUpperCase() as AiaDiagnosticMode) : null),
    diagnosticSummary: canvas.diagnostic as unknown as Prisma.InputJsonValue,
    weeklyDays: canvas.profile?.daysPerWeek ?? null,
    sessionMinutes: canvas.profile?.minutesPerSession ?? null,
    estimatedDays: computed.plan.calendarDays,
    recommendedPackage: PACKAGE[computed.plan.package],
    showFinale: canvas.showFinale,
    spans: computed.spans,
  };
}

const moduleData = (m: Canvas['modules'][number], span: { startDay: number; endDay: number } | undefined) => ({
  title: m.title,
  minutes: m.minutes,
  startDay: span?.startDay ?? null,
  endDay: span?.endDay ?? null,
  resources: { kind: m.resource.kind, title: m.resource.title, toolKey: m.toolKey } as Prisma.InputJsonValue,
  practicalTask: m.practice,
});

/** Statuses of the unfinished modules follow the order (the first one is "in progress"); the plan's progress is recomputed. */
async function recompute(tx: Tx, planId: string): Promise<void> {
  const [plan, modules] = await Promise.all([tx.aiaLearningPlan.findUniqueOrThrow({ where: { id: planId } }), tx.aiaPlanModule.findMany({ where: { planId }, orderBy: { orderIndex: 'asc' } })]);
  const done = modules.filter((m) => m.completedAt !== null).length;
  let firstOpen = true;
  for (const m of modules) {
    const status: AiaModuleStatus = m.completedAt ? 'COMPLETED' : firstOpen ? 'IN_PROGRESS' : 'LOCKED';
    if (!m.completedAt) firstOpen = false;
    if (m.status !== status) await tx.aiaPlanModule.update({ where: { id: m.id }, data: { status } });
  }
  const finished = modules.length > 0 && done === modules.length;
  await tx.aiaLearningPlan.update({
    where: { id: planId },
    data: {
      progressPercent: modules.length ? Math.round((done / modules.length) * 100) : 0,
      lastActivityAt: new Date(),
      // A paused plan stays paused and an archived one stays archived, whatever the progress says.
      ...(plan.status === 'ACTIVE' || plan.status === 'COMPLETED' ? { status: finished ? 'COMPLETED' : 'ACTIVE', completedAt: finished ? (plan.completedAt ?? new Date()) : null } : {}),
    },
  });
}

/**
 * Row lock on one plan for the rest of the transaction. Every write that depends on what the plan looks like
 * (sync, marking, adding chat lines) takes it first and then re-reads, so two requests at the same instant -
 * or a request racing an archive - queue up instead of working from stale reads.
 */
async function lockPlan(tx: Tx, planId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "aia_learning_plans" WHERE "id" = ${planId} FOR UPDATE`;
}

const toRole = (role: 'aia' | 'guest') => (role === 'aia' ? 'AIA' : 'USER');

// One INSERT gives every row the same database timestamp; a millisecond step per line keeps the order of the conversation.
const stamped = (planId: string, language: string, lines: PlanLine[]) => {
  const start = Date.now();
  return lines.map((l, i) => ({ planId, role: toRole(l.role), content: l.text, language, createdAt: new Date(start + i) }));
};

export async function createPlan(userId: string, input: { canvas: Canvas; language: string; lines: PlanLine[] }): Promise<PlanView> {
  const { spans, ...fields } = planFields(input.canvas, input.language);
  try {
    const id = await prisma.$transaction(async (tx) => {
      // Saving never replaces a plan on its own: an open plan the page did not know about (another window, a failed restore)
      // must be archived on purpose first (POST /archive after the student confirmed), otherwise its progress would vanish.
      const open = await tx.aiaLearningPlan.findFirst({ where: { userId, status: { not: 'ARCHIVED' } }, select: { id: true } });
      if (open) throw new PlanError('A saved plan already exists; archive it first.', 409, 'PLAN_EXISTS');
      // The archive is a history, not a store: only the newest plans (and their lines) are kept, so repeated saves cannot grow it without end.
      const stale = await tx.aiaLearningPlan.findMany({ where: { userId, status: 'ARCHIVED' }, orderBy: { createdAt: 'desc' }, skip: MAX_ARCHIVED_PLANS, select: { id: true } });
      if (stale.length > 0) await tx.aiaLearningPlan.deleteMany({ where: { id: { in: stale.map((p) => p.id) } } });
      const created = await tx.aiaLearningPlan.create({
        data: { userId, ...fields, modules: { create: input.canvas.modules.map((m, i) => ({ orderIndex: i, ...moduleData(m, spans[i]) })) } },
      });
      if (input.lines.length > 0) {
        await tx.aiaChatMessage.createMany({ data: stamped(created.id, input.language, input.lines.slice(-20)) });
      }
      await recompute(tx, created.id);
      return created.id;
    });
    return viewOf(await prisma.aiaLearningPlan.findFirstOrThrow({ where: { id, userId }, ...withModules }));
  } catch (err) {
    // Two saves at the same instant: the partial unique index lets exactly one open plan through.
    if ((err as { code?: string }).code === 'P2002') throw new PlanError('A plan is already being saved.', 409, 'CONCURRENT_SAVE');
    throw err;
  }
}

/** One of the caller's plans that is not archived, by id: another window may have archived or replaced it, which is simply a 404. */
async function openPlanById(userId: string, planId: string) {
  const plan = await prisma.aiaLearningPlan.findFirst({ where: { id: planId, userId, status: { not: 'ARCHIVED' } }, select: { id: true } });
  if (!plan) throw notFound();
  return plan;
}

async function viewById(userId: string, planId: string): Promise<PlanView> {
  const row = await prisma.aiaLearningPlan.findFirst({ where: { id: planId, userId }, ...withModules });
  if (!row) throw notFound();
  return viewOf(row);
}

/**
 * Aia changed the course during the conversation: update THAT plan in place (the one the page shows - not "whatever is
 * current", which another window may have replaced), keeping the progress of modules that stay (matched by title).
 */
export async function syncPlan(userId: string, input: { planId: string; canvas: Canvas; language: string }): Promise<PlanView> {
  const probe = await openPlanById(userId, input.planId);
  const { spans, ...fields } = planFields(input.canvas, input.language);
  const key = (t: string) => t.trim().toLowerCase();

  await prisma.$transaction(async (tx) => {
    await lockPlan(tx, probe.id);
    // Re-read under the lock: a parallel save may have changed the modules, or an archive may have closed the plan.
    const plan = await tx.aiaLearningPlan.findFirst({ where: { id: probe.id, userId, status: { not: 'ARCHIVED' } }, ...withModules });
    if (!plan) throw notFound();
    if (plan.teachingLanguage !== input.language) throw new PlanError('The teaching language of a saved plan cannot change; start a new plan.', 409, 'LANGUAGE_CHANGED');
    await tx.aiaLearningPlan.update({ where: { id: plan.id }, data: fields });
    // Free the order slots first (unique [planId, orderIndex]), then place every module.
    await tx.aiaPlanModule.updateMany({ where: { planId: plan.id }, data: { orderIndex: { increment: 1000 } } });
    const unused = new Map<string, typeof plan.modules>();
    for (const m of plan.modules) unused.set(key(m.title), [...(unused.get(key(m.title)) ?? []), m]);
    const kept = new Set<string>();
    for (const [i, m] of input.canvas.modules.entries()) {
      const match = unused.get(key(m.title))?.shift();
      if (match) {
        kept.add(match.id);
        await tx.aiaPlanModule.update({ where: { id: match.id }, data: { orderIndex: i, ...moduleData(m, spans[i]) } });
      } else {
        await tx.aiaPlanModule.create({ data: { planId: plan.id, orderIndex: i, ...moduleData(m, spans[i]) } });
      }
    }
    // Modules Aia dropped go away together with their mini chats (otherwise those lines would drift into the main conversation).
    const removed = plan.modules.filter((m) => !kept.has(m.id)).map((m) => m.id);
    if (removed.length > 0) {
      await tx.aiaChatMessage.deleteMany({ where: { planId: plan.id, moduleId: { in: removed } } });
      await tx.aiaPlanModule.deleteMany({ where: { planId: plan.id, id: { in: removed } } });
    }
    await recompute(tx, plan.id);
  });
  return viewById(userId, probe.id);
}

export async function setModuleCompleted(userId: string, moduleId: string, completed: boolean): Promise<PlanView> {
  const probe = await prisma.aiaPlanModule.findFirst({ where: { id: moduleId, plan: { userId, status: { not: 'ARCHIVED' } } }, select: { planId: true } });
  if (!probe) throw notFound();
  await prisma.$transaction(async (tx) => {
    await lockPlan(tx, probe.planId);
    // Re-read under the lock: the plan may have been archived, paused or re-synced since the probe above.
    const module = await tx.aiaPlanModule.findFirst({ where: { id: moduleId, plan: { userId, status: { not: 'ARCHIVED' } } }, include: { plan: true } });
    if (!module) throw notFound();
    if (module.plan.status === 'PAUSED') throw new PlanError('The plan is paused; resume it to continue.', 409, 'PLAN_PAUSED');
    // Idempotent: marking an already completed module again changes nothing.
    if (completed !== (module.completedAt !== null)) {
      await tx.aiaPlanModule.update({ where: { id: moduleId }, data: { completedAt: completed ? new Date() : null } });
    }
    await recompute(tx, module.planId);
  });
  return viewById(userId, probe.planId);
}

async function setPaused(userId: string, planId: string, pause: boolean): Promise<PlanView> {
  const probe = await openPlanById(userId, planId);
  await prisma.$transaction(async (tx) => {
    await lockPlan(tx, probe.id);
    const plan = await tx.aiaLearningPlan.findFirst({ where: { id: probe.id, userId, status: { not: 'ARCHIVED' } } });
    if (!plan) throw notFound();
    if (plan.status === 'COMPLETED') throw new PlanError('A finished plan cannot be paused.', 409, 'PLAN_COMPLETED');
    if (pause && plan.status === 'ACTIVE') {
      await tx.aiaLearningPlan.update({ where: { id: plan.id }, data: { status: 'PAUSED', pausedAt: new Date() } });
    } else if (!pause && plan.status === 'PAUSED') {
      // Resuming keeps every module exactly as it was. The status is derived again: while it was paused the course
      // may have changed (Aia dropped the last open module), so "resume" can mean "this plan is finished".
      await tx.aiaLearningPlan.update({ where: { id: plan.id }, data: { status: 'ACTIVE', pausedAt: null } });
      await recompute(tx, plan.id);
    }
    // Pausing a paused plan / resuming an active one changes nothing: both are idempotent.
  });
  return viewById(userId, probe.id);
}
export const pausePlan = (userId: string, planId: string) => setPaused(userId, planId, true);
export const resumePlan = (userId: string, planId: string) => setPaused(userId, planId, false);

/**
 * "New diagnostic": the plan moves to the archive (the conversation and progress stay readable in the history).
 * With `planId` only that plan is archived (a window archives the plan it shows, never one a newer window built);
 * without it, whatever is open - used after the student confirmed replacing a plan this page did not know about.
 */
export async function archiveCurrentPlan(userId: string, planId?: string): Promise<{ archived: number }> {
  const result = await prisma.aiaLearningPlan.updateMany({ where: { userId, status: { not: 'ARCHIVED' }, ...(planId ? { id: planId } : {}) }, data: { status: 'ARCHIVED' } });
  return { archived: result.count };
}

// ---------- conversation ----------

// Called inside a transaction that holds the plan's row lock, so the count and the insert cannot interleave with another request's.
async function assertRoom(tx: Tx, planId: string, adding: number) {
  const count = await tx.aiaChatMessage.count({ where: { planId } });
  if (count + adding > MAX_MESSAGES_PER_PLAN) throw new PlanError('The saved conversation of this plan is full.', 409, 'CHAT_FULL');
}

export async function appendLines(userId: string, planId: string, lines: PlanLine[]): Promise<{ saved: number }> {
  const probe = await openPlanById(userId, planId);
  await prisma.$transaction(async (tx) => {
    await lockPlan(tx, probe.id);
    const plan = await tx.aiaLearningPlan.findFirst({ where: { id: probe.id, userId, status: { not: 'ARCHIVED' } }, select: { id: true, teachingLanguage: true } });
    if (!plan) throw notFound();
    await assertRoom(tx, plan.id, lines.length);
    await tx.aiaChatMessage.createMany({ data: stamped(plan.id, plan.teachingLanguage, lines) });
  });
  return { saved: lines.length };
}

/** Throws 404 unless the module belongs to one of the user's non-archived plans. */
export async function assertModuleOwned(userId: string, moduleId: string) {
  const module = await prisma.aiaPlanModule.findFirst({ where: { id: moduleId, plan: { userId, status: { not: 'ARCHIVED' } } }, select: { id: true, planId: true, plan: { select: { teachingLanguage: true } } } });
  if (!module) throw notFound();
  return module;
}

export async function moduleMessages(userId: string, moduleId: string) {
  await assertModuleOwned(userId, moduleId);
  const rows = await prisma.aiaChatMessage.findMany({ where: { moduleId }, orderBy: { createdAt: 'desc' }, take: 50 });
  return rows.reverse().map((m) => ({ id: m.id, role: m.role === 'AIA' ? ('aia' as const) : ('guest' as const), text: m.content, createdAt: m.createdAt }));
}

export async function saveModuleExchange(userId: string, moduleId: string, question: string, answer: string): Promise<void> {
  const probe = await assertModuleOwned(userId, moduleId);
  await prisma.$transaction(async (tx) => {
    await lockPlan(tx, probe.planId);
    // Re-read under the lock: the module may have been dropped by a sync, or the plan archived, while the model was answering.
    const module = await tx.aiaPlanModule.findFirst({ where: { id: moduleId, plan: { userId, status: { not: 'ARCHIVED' } } }, select: { planId: true, plan: { select: { teachingLanguage: true } } } });
    if (!module) throw notFound();
    await assertRoom(tx, module.planId, 2);
    const lines = stamped(module.planId, module.plan.teachingLanguage, [{ role: 'guest', text: question }, { role: 'aia', text: answer }]);
    await tx.aiaChatMessage.createMany({ data: lines.map((l) => ({ ...l, moduleId })) });
  }).catch((err) => {
    // The module vanished between the check and the insert (a sync dropped it): the foreign key says so; that is a 404, not a crash.
    if ((err as { code?: string }).code === 'P2003') throw notFound();
    throw err;
  });
}
