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
 *  - one OPEN plan (ACTIVE or PAUSED) per user: creating a plan archives the previous one in the same
 *    transaction (the database also enforces it with a partial unique index);
 *  - progress is computed on the server: progressPercent = completed modules / modules.
 */
import { Prisma, AiaModuleStatus, AiaPlanStatus, AiaDiagnosticMode, AiaPackage } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { Canvas, PublicCanvas, PublicModule, canvasSchema, computePlan, toPublicCanvas } from '../aiaDemo/canvas';

export class PlanError extends Error {
  constructor(message: string, readonly status: number, readonly code: string) {
    super(message);
    this.name = 'PlanError';
  }
}

const notFound = () => new PlanError('No such plan or module.', 404, 'NOT_FOUND');
const MAX_MESSAGES_PER_PLAN = 500;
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
  const publicCanvas = toPublicCanvas(checked.success ? checked.data : canvasOf(plan));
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
      ...(plan.status === 'PAUSED' ? {} : { status: finished ? 'COMPLETED' : 'ACTIVE', completedAt: finished ? (plan.completedAt ?? new Date()) : null }),
    },
  });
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
      await tx.aiaLearningPlan.updateMany({ where: { userId, status: { not: 'ARCHIVED' } }, data: { status: 'ARCHIVED' } });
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

/** Aia changed the course during the conversation: update the open plan in place, keeping the progress of modules that stay (matched by title). */
export async function syncPlan(userId: string, input: { canvas: Canvas; language: string }): Promise<PlanView> {
  const plan = await currentRow(userId);
  if (!plan) throw notFound();
  if (plan.teachingLanguage !== input.language) throw new PlanError('The teaching language of a saved plan cannot change; start a new plan.', 409, 'LANGUAGE_CHANGED');
  const { spans, ...fields } = planFields(input.canvas, input.language);
  const key = (t: string) => t.trim().toLowerCase();

  await prisma.$transaction(async (tx) => {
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
  return (await getCurrentPlan(userId))!;
}

export async function setModuleCompleted(userId: string, moduleId: string, completed: boolean): Promise<PlanView> {
  const module = await prisma.aiaPlanModule.findFirst({ where: { id: moduleId, plan: { userId } }, include: { plan: true } });
  if (!module || module.plan.status === 'ARCHIVED') throw notFound();
  if (module.plan.status === 'PAUSED') throw new PlanError('The plan is paused; resume it to continue.', 409, 'PLAN_PAUSED');
  await prisma.$transaction(async (tx) => {
    // Idempotent: marking an already completed module again changes nothing.
    if (completed !== (module.completedAt !== null)) {
      await tx.aiaPlanModule.update({ where: { id: moduleId }, data: { completedAt: completed ? new Date() : null } });
    }
    await recompute(tx, module.planId);
  });
  return (await getCurrentPlan(userId))!;
}

async function setPaused(userId: string, pause: boolean): Promise<PlanView> {
  const plan = await currentRow(userId);
  if (!plan) throw notFound();
  if (plan.status === 'COMPLETED') throw new PlanError('A finished plan cannot be paused.', 409, 'PLAN_COMPLETED');
  if (pause && plan.status === 'ACTIVE') {
    await prisma.aiaLearningPlan.update({ where: { id: plan.id }, data: { status: 'PAUSED', pausedAt: new Date() } });
  } else if (!pause && plan.status === 'PAUSED') {
    // Resuming keeps every module exactly as it was; the last activity moves to now.
    await prisma.aiaLearningPlan.update({ where: { id: plan.id }, data: { status: 'ACTIVE', pausedAt: null, lastActivityAt: new Date() } });
  }
  return (await getCurrentPlan(userId))!;
}
export const pausePlan = (userId: string) => setPaused(userId, true);
export const resumePlan = (userId: string) => setPaused(userId, false);

/** "New diagnostic": the current plan moves to the archive (the conversation and progress stay readable in the history). */
export async function archiveCurrentPlan(userId: string): Promise<{ archived: number }> {
  const result = await prisma.aiaLearningPlan.updateMany({ where: { userId, status: { not: 'ARCHIVED' } }, data: { status: 'ARCHIVED' } });
  return { archived: result.count };
}

// ---------- conversation ----------

async function assertRoom(planId: string, adding: number) {
  const count = await prisma.aiaChatMessage.count({ where: { planId } });
  if (count + adding > MAX_MESSAGES_PER_PLAN) throw new PlanError('The saved conversation of this plan is full.', 409, 'CHAT_FULL');
}

export async function appendLines(userId: string, lines: PlanLine[]): Promise<{ saved: number }> {
  const plan = await currentRow(userId);
  if (!plan) throw notFound();
  await assertRoom(plan.id, lines.length);
  await prisma.aiaChatMessage.createMany({ data: stamped(plan.id, plan.teachingLanguage, lines) });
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
  const module = await assertModuleOwned(userId, moduleId);
  await assertRoom(module.planId, 2);
  const lines = stamped(module.planId, module.plan.teachingLanguage, [{ role: 'guest', text: question }, { role: 'aia', text: answer }]);
  await prisma.aiaChatMessage.createMany({ data: lines.map((l) => ({ ...l, moduleId })) });
}
