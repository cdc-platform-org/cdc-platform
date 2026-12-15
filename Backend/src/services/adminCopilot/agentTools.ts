/**
 * Admin copilot - write tools for the AI teacher agent (settings, curated sources, 7-day knowledge refresh,
 * publish / reject / rollback) and for IAKO assistant profiles and their tool / training assignments.
 * Exports: agentWriteTools.
 */
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { DIGITAL_TOOLS } from '../../config/digitalTools';
import { refreshCourseKnowledge, rollbackToVersion } from '../courseKnowledge';
// A ready-made course's update proposal rewrites its outdated lessons on publish and drops its fresh sources on reject.
import { publishCourseVersion, rejectCourseVersion } from '../readyCourseAgent';
import { isOfficialUrl } from '../knowledgeCurator/sourceRegistry';
import { assertLinkableMentorCourse, MaterialLinkError } from '../materialRights/library';
import { CopilotError, WriteTool, change } from './types';

async function loadConfig(courseId: string) {
  const config = await prisma.courseAgentConfig.findUnique({ where: { courseId }, include: { course: { select: { title: true } } } });
  if (!config) throw new CopilotError('This course has no AI teacher agent.', 404);
  return config;
}

const configSchema = z.object({
  courseId: z.string().uuid(),
  autoUpdateEnabled: z.boolean().optional(),
  autoPublish: z.boolean().optional(),
  updateIntervalDays: z.number().int().min(1).max(30).optional(),
  minValidRatio: z.number().min(0.1).max(1).optional(),
  maxCostUsdPerRun: z.number().min(0.05).max(20).optional(),
  topic: z.string().trim().min(10).max(4000).optional(),
  mentorCourseId: z.string().uuid().nullable().optional(),
});

const updateAgentConfig: WriteTool = {
  kind: 'write',
  name: 'update_agent_config',
  description: 'Change AI teacher agent settings: automatic 7-day update on/off, auto-publish on/off, interval days, validation threshold, per-run cost cap (USD), subject topic.',
  argsHint: '{ "courseId": uuid, "autoUpdateEnabled"?, "autoPublish"?, "updateIntervalDays"?: 1-30, "minValidRatio"?: 0.1-1, "maxCostUsdPerRun"?, "topic"?, "mentorCourseId"? }',
  schema: configSchema,
  async prepare(args: z.infer<typeof configSchema>) {
    const config = await loadConfig(args.courseId);
    const { courseId: _id, ...fields } = args;
    const changes = Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => change(k, (config as unknown as Record<string, unknown>)[k], v));
    if (!changes.length) throw new CopilotError('No fields to change.');
    // The same rules as the admin settings route: a course that reads official sources only has an admin decision for every update, and one AI-teacher
    // structure belongs to one catalog course (a shared one would open another course's AI teacher).
    if (args.autoPublish === true && config.officialSourcesOnly) throw new CopilotError('Auto-publish cannot be turned on for a course that reads official sources only: every update needs an admin decision.');
    if (args.mentorCourseId && (await prisma.courseAgentConfig.findFirst({ where: { mentorCourseId: args.mentorCourseId, courseId: { not: args.courseId } }, select: { id: true } }))) {
      throw new CopilotError('This AI-teacher structure already belongs to another course.', 409);
    }
    if (args.mentorCourseId && args.mentorCourseId !== config.mentorCourseId) {
      await assertLinkableMentorCourse(args.mentorCourseId, args.courseId).catch((err) => {
        throw err instanceof MaterialLinkError ? new CopilotError(err.message, err.status) : err;
      });
    }
    if (config.ragBuildStatus && args.mentorCourseId !== undefined && args.mentorCourseId !== config.mentorCourseId) {
      throw new CopilotError('The AI-teacher structure of an agent-built course cannot be re-linked.', 409);
    }
    const warnings = args.autoPublish === true ? ['Auto-publish skips admin review: new knowledge versions go live by themselves when validation passes.'] : undefined;
    return { args, preview: { summary: 'Change AI teacher agent settings', target: { type: 'Course agent', id: config.courseId, label: config.course.title }, changes, warnings } };
  },
  async apply(args: z.infer<typeof configSchema>) {
    const { courseId, ...data } = args;
    await prisma.courseAgentConfig.update({ where: { courseId }, data });
  },
};

const sourceSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('add'), courseId: z.string().uuid(), url: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'https only'), label: z.string().trim().min(2).max(120), kind: z.enum(['RSS', 'PAGE']).default('PAGE') }),
  z.object({ op: z.literal('remove'), courseId: z.string().uuid(), sourceId: z.string().uuid() }),
]);

const knowledgeSource: WriteTool = {
  kind: 'write',
  name: 'knowledge_source',
  description: 'Add or remove a curated source link (https page or RSS) that the weekly knowledge refresh reads.',
  argsHint: '{ "op": "add", "courseId": uuid, "url": https url, "label": string, "kind"?: "RSS"|"PAGE" } or { "op": "remove", "courseId": uuid, "sourceId": uuid }',
  schema: sourceSchema,
  async prepare(args: z.infer<typeof sourceSchema>) {
    const config = await loadConfig(args.courseId);
    const target = { type: 'Course agent', id: config.courseId, label: config.course.title };
    if (args.op === 'add' && config.officialSourcesOnly && !isOfficialUrl(args.url)) throw new CopilotError('This course reads official sources only: the host of this link is not on the official allow-list.');
    if (args.op === 'add') return { args, preview: { summary: 'Add knowledge source', target, changes: [change('source', '', `${args.label} (${args.kind}) ${args.url}`)] } };
    const src = await prisma.courseKnowledgeSource.findFirst({ where: { id: args.sourceId, courseId: args.courseId } });
    if (!src) throw new CopilotError('Source not found.', 404);
    return { args, preview: { summary: 'Remove knowledge source', target, changes: [change('source', `${src.label} ${src.url}`, '(removed)')] } };
  },
  async apply(args: z.infer<typeof sourceSchema>) {
    if (args.op === 'add') {
      await prisma.courseKnowledgeSource.upsert({
        where: { courseId_url: { courseId: args.courseId, url: args.url } },
        create: { courseId: args.courseId, url: args.url, label: args.label, kind: args.kind },
        update: { label: args.label, kind: args.kind, active: true },
      });
    } else {
      await prisma.courseKnowledgeSource.deleteMany({ where: { id: args.sourceId, courseId: args.courseId } });
    }
  },
};

const refreshSchema = z.object({ courseId: z.string().uuid() });
const refreshKnowledge: WriteTool = {
  kind: 'write',
  name: 'refresh_course_knowledge',
  description: 'Run the 7-day knowledge refresh now (dry run: always creates a DRAFT version for review, never publishes). Uses AI and may cost money.',
  argsHint: '{ "courseId": uuid }',
  schema: refreshSchema,
  async prepare(args: z.infer<typeof refreshSchema>) {
    const config = await loadConfig(args.courseId);
    const sources = await prisma.courseKnowledgeSource.count({ where: { courseId: args.courseId, active: true } });
    return {
      args,
      preview: {
        summary: 'Create a new DRAFT knowledge version now',
        target: { type: 'Course agent', id: config.courseId, label: config.course.title },
        changes: [change('active sources', '', String(sources)), change('cost cap (USD)', '', String(config.maxCostUsdPerRun))],
        warnings: ['Calls the AI model (cost). The result is a DRAFT; publishing is a separate confirmed step.'],
      },
    };
  },
  async apply(args: z.infer<typeof refreshSchema>) {
    return refreshCourseKnowledge(args.courseId, 'ADMIN_MANUAL');
  },
};

const versionSchema = z.object({ versionId: z.string().uuid(), op: z.enum(['publish', 'reject', 'rollback']), reason: z.string().trim().min(3).max(500).optional() });
const versionAction: WriteTool = {
  kind: 'write',
  name: 'knowledge_version_action',
  description: 'Publish a DRAFT knowledge version, reject a DRAFT (reason required), or roll back to a previously published version.',
  argsHint: '{ "versionId": uuid, "op": "publish"|"reject"|"rollback", "reason"?: string (for reject) }',
  schema: versionSchema,
  async prepare(args: z.infer<typeof versionSchema>) {
    const v = await prisma.courseKnowledgeVersion.findUnique({ where: { id: args.versionId }, include: { course: { select: { title: true } } } });
    if (!v) throw new CopilotError('Version not found.', 404);
    if (args.op === 'reject' && !args.reason) throw new CopilotError('A reason is required to reject a version.');
    const allowed = args.op === 'rollback' ? ['SUPERSEDED', 'ROLLED_BACK'] : ['DRAFT'];
    if (!allowed.includes(v.status)) throw new CopilotError(`Cannot ${args.op} a version in status ${v.status}.`);
    const diff = v.diff as { added?: string[]; updated?: string[]; expired?: string[] } | null;
    return {
      args,
      preview: {
        summary: `${args.op} knowledge version ${v.version}`,
        target: { type: 'Knowledge version', id: v.id, label: `${v.course.title} v${v.version}` },
        changes: [change('status', v.status, args.op === 'publish' ? 'PUBLISHED' : args.op === 'reject' ? 'REJECTED' : 'PUBLISHED (restored)'), change('diff', '', v.summary ?? `${diff?.added?.length ?? 0} new, ${diff?.updated?.length ?? 0} updated, ${diff?.expired?.length ?? 0} expired`)],
        warnings: args.op === 'publish' || args.op === 'rollback' ? ['Students\' AI teacher will use this knowledge from the next lesson.'] : undefined,
      },
    };
  },
  async apply(args: z.infer<typeof versionSchema>, ctx) {
    if (args.op === 'publish') await publishCourseVersion(args.versionId, ctx.adminId);
    else if (args.op === 'reject') await rejectCourseVersion(args.versionId, args.reason as string, ctx.adminId);
    else await rollbackToVersion(args.versionId, ctx.adminId);
  },
};

const profileSchema = z.object({
  profileId: z.string().uuid(),
  temperature: z.number().min(0).max(1).optional(),
  visionEnabled: z.boolean().optional(),
  active: z.boolean().optional(),
  systemPrompt: z.string().trim().min(1).max(8000).optional(),
  inScope: z.string().trim().min(1).max(4000).optional(),
  outOfScope: z.string().trim().max(4000).nullable().optional(),
  mentorTagline: z.string().trim().max(200).nullable().optional(),
  welcomeMessageKa: z.string().trim().max(2000).nullable().optional(),
  welcomeMessageEn: z.string().trim().max(2000).nullable().optional(),
});
const updateProfile: WriteTool = {
  kind: 'write',
  name: 'update_ai_profile',
  description: 'Change an IAKO assistant profile: temperature (0-1), vision on/off, active on/off, prompts (systemPrompt, inScope, outOfScope), tagline, welcome messages.',
  argsHint: '{ "profileId": uuid, "temperature"?, "visionEnabled"?, "active"?, "systemPrompt"?, "inScope"?, "outOfScope"?, "mentorTagline"?, "welcomeMessageKa"?, "welcomeMessageEn"? }',
  schema: profileSchema,
  async prepare(args: z.infer<typeof profileSchema>) {
    const p = await prisma.iakoAssistantProfile.findUnique({ where: { id: args.profileId } });
    if (!p) throw new CopilotError('Profile not found.', 404);
    const { profileId: _id, ...fields } = args;
    const changes = Object.entries(fields).filter(([, v]) => v !== undefined).map(([k, v]) => change(k, (p as unknown as Record<string, unknown>)[k], v));
    if (!changes.length) throw new CopilotError('No fields to change.');
    return {
      args,
      preview: { summary: 'Change AI assistant profile', target: { type: 'IAKO profile', id: p.id, label: p.name }, changes, warnings: args.active === false ? ['Students using this assistant will lose it.'] : undefined },
    };
  },
  async apply(args: z.infer<typeof profileSchema>) {
    const { profileId, ...data } = args;
    await prisma.iakoAssistantProfile.update({ where: { id: profileId }, data });
  },
};

const assignmentSchema = z.object({ target: z.enum(['digital-tool', 'live-training']), targetId: z.string().min(1).max(120), profileId: z.string().uuid().nullable() });
const setAssignment: WriteTool = {
  kind: 'write',
  name: 'set_ai_assignment',
  description: 'Assign an AI assistant profile to a digital tool (by tool key) or a live training (by id), or unassign it (profileId null).',
  argsHint: '{ "target": "digital-tool"|"live-training", "targetId": tool key or training uuid, "profileId": uuid|null }',
  schema: assignmentSchema,
  async prepare(args: z.infer<typeof assignmentSchema>) {
    let label = args.targetId;
    if (args.target === 'digital-tool') {
      const tool = DIGITAL_TOOLS.find((t) => t.key === args.targetId);
      if (!tool) throw new CopilotError(`Unknown digital tool key "${args.targetId}".`);
      label = tool.label;
    } else {
      const t = await prisma.liveTraining.findUnique({ where: { id: args.targetId }, select: { title: true } });
      if (!t) throw new CopilotError('Live training not found.', 404);
      label = t.title;
    }
    const where = args.target === 'digital-tool' ? { digitalToolKey: args.targetId } : { liveTrainingId: args.targetId };
    const [current, next] = await Promise.all([
      prisma.iakoProfileAssignment.findFirst({ where, select: { profile: { select: { name: true } } } }),
      args.profileId ? prisma.iakoAssistantProfile.findUnique({ where: { id: args.profileId }, select: { name: true, active: true } }) : Promise.resolve(null),
    ]);
    if (args.profileId && !next) throw new CopilotError('Profile not found.', 404);
    return {
      args,
      preview: {
        summary: args.profileId ? 'Assign AI assistant' : 'Remove AI assistant assignment',
        target: { type: args.target, id: args.targetId, label },
        changes: [change('assistant', current?.profile.name ?? '(none)', next?.name ?? '(none)')],
        warnings: next && !next.active ? ['This profile is inactive.'] : undefined,
      },
    };
  },
  async apply(args: z.infer<typeof assignmentSchema>) {
    const where = args.target === 'digital-tool' ? { digitalToolKey: args.targetId } : { liveTrainingId: args.targetId };
    if (args.profileId === null) {
      await prisma.iakoProfileAssignment.deleteMany({ where });
      return;
    }
    const existing = await prisma.iakoProfileAssignment.findFirst({ where, select: { id: true } });
    if (existing) await prisma.iakoProfileAssignment.update({ where: { id: existing.id }, data: { profileId: args.profileId } });
    else await prisma.iakoProfileAssignment.create({ data: { profileId: args.profileId, ...where } as Prisma.IakoProfileAssignmentUncheckedCreateInput });
  },
};

export const agentWriteTools: WriteTool[] = [updateAgentConfig, knowledgeSource, refreshKnowledge, versionAction, updateProfile, setAssignment];
