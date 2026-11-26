/**
 * Admin copilot - read-only tools (reports and status checks). They run immediately and change nothing.
 * Exports: readTools.
 * Money amounts are returned in GEL (stored as tetri); the whole copilot is SUPER_ADMIN only.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { DIGITAL_TOOLS } from '../../config/digitalTools';
import { getCurrentPrice } from '../learning/coursePricing';
import { ReadTool, tbilisiDayStart } from './types';

const gel = (minor: number) => Math.round(minor) / 100;

const salesReport: ReadTool = {
  kind: 'read',
  name: 'sales_report',
  description: 'Digital product sales and course enrollments for a period (default: today, Georgia time). Use for "how many / which products were sold".',
  argsHint: '{ "date"?: "YYYY-MM-DD" (first day, default today), "days"?: 1-90 (default 1) }',
  schema: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), days: z.number().int().min(1).max(90).default(1) }),
  async run(args: { date?: string; days: number }) {
    const from = tbilisiDayStart(args.date);
    const to = new Date(from.getTime() + args.days * 86_400_000);
    const [purchases, enrollments] = await Promise.all([
      prisma.productPurchase.findMany({
        where: { paymentStatus: 'COMPLETED', createdAt: { gte: from, lt: to } },
        select: { amount: true, product: { select: { id: true, title: true, titleEn: true } } },
      }),
      prisma.courseEnrollment.findMany({ where: { grantedAt: { gte: from, lt: to } }, select: { course: { select: { id: true, title: true } } } }),
    ]);
    const products = new Map<string, { title: string; sold: number; revenueGel: number }>();
    for (const p of purchases) {
      const row = products.get(p.product.id) ?? { title: p.product.titleEn || p.product.title, sold: 0, revenueGel: 0 };
      row.sold += 1;
      row.revenueGel += gel(p.amount);
      products.set(p.product.id, row);
    }
    const courses = new Map<string, { title: string; enrollments: number }>();
    for (const e of enrollments) {
      const row = courses.get(e.course.id) ?? { title: e.course.title, enrollments: 0 };
      row.enrollments += 1;
      courses.set(e.course.id, row);
    }
    return {
      periodFrom: from.toISOString(),
      periodTo: to.toISOString(),
      productsSold: purchases.length,
      productRevenueGel: Math.round(purchases.reduce((a, p) => a + p.amount, 0)) / 100,
      products: [...products.values()].sort((a, b) => b.sold - a.sold).slice(0, 30),
      courseEnrollments: enrollments.length,
      courses: [...courses.values()].sort((a, b) => b.enrollments - a.enrollments).slice(0, 30),
      note: 'Course enrollments include free and admin-granted ones; they are not all paid sales.',
    };
  },
};

const listCourses: ReadTool = {
  kind: 'read',
  name: 'list_courses',
  description: 'Find courses by title/category and see status, current price, sale, teaching languages and whether an AI teacher agent exists.',
  argsHint: '{ "query"?: string, "limit"?: 1-30 }',
  schema: z.object({ query: z.string().max(100).optional(), limit: z.number().int().min(1).max(30).default(15) }),
  async run(args: { query?: string; limit: number }) {
    const rows = await prisma.course.findMany({
      where: args.query ? { OR: [{ title: { contains: args.query, mode: 'insensitive' } }, { titleEn: { contains: args.query, mode: 'insensitive' } }, { category: { contains: args.query, mode: 'insensitive' } }] } : undefined,
      orderBy: { createdAt: 'desc' },
      take: args.limit,
      select: { id: true, title: true, category: true, status: true, originalPrice: true, isOnSale: true, discountPercent: true, discountEndDate: true, teachingLanguages: true, agentConfig: { select: { id: true } } },
    });
    return rows.map((c) => ({
      id: c.id, title: c.title, category: c.category, status: c.status,
      priceGel: gel(c.originalPrice), currentPriceGel: gel(getCurrentPrice(c)), onSale: c.isOnSale, discountPercent: c.discountPercent,
      teachingLanguages: c.teachingLanguages, hasAiTeacher: !!c.agentConfig,
    }));
  },
};

const getCourse: ReadTool = {
  kind: 'read',
  name: 'get_course',
  description: 'Full meta of one course: titles, descriptions (ka/en and the 9-language set), price/sale, languages, studios, skills.',
  argsHint: '{ "courseId": uuid }',
  schema: z.object({ courseId: z.string().uuid() }),
  async run(args: { courseId: string }) {
    const c = await prisma.course.findUnique({ where: { id: args.courseId }, include: { agentConfig: { select: { descriptionByLocale: true, updateIntervalDays: true, autoUpdateEnabled: true } } } });
    if (!c) return { error: 'Course not found.' };
    return {
      id: c.id, title: c.title, titleEn: c.titleEn, category: c.category, status: c.status,
      descriptionKa: c.description, descriptionEn: c.descriptionEn, descriptionByLocale: c.agentConfig?.descriptionByLocale ?? null,
      priceGel: gel(c.originalPrice), isOnSale: c.isOnSale, discountPercent: c.discountPercent, discountEndDate: c.discountEndDate,
      teachingLanguages: c.teachingLanguages, learnTools: c.learnTools, skillsTaught: c.skillsTaught,
    };
  },
};

const courseAgentStatus: ReadTool = {
  kind: 'read',
  name: 'course_agent_status',
  description: 'Status of a course AI teacher agent: settings, last/next 7-day update, versions with diff/validation summary, sources, recent runs and cost.',
  argsHint: '{ "courseId": uuid }',
  schema: z.object({ courseId: z.string().uuid() }),
  async run(args: { courseId: string }) {
    const [config, sources, versions, runs] = await Promise.all([
      prisma.courseAgentConfig.findUnique({ where: { courseId: args.courseId }, select: { topic: true, autoUpdateEnabled: true, autoPublish: true, updateIntervalDays: true, lastKnowledgeUpdateAt: true, nextKnowledgeUpdateAt: true, activeKnowledgeVersionId: true, maxCostUsdPerRun: true, minValidRatio: true, mentorCourseId: true } }),
      prisma.courseKnowledgeSource.findMany({ where: { courseId: args.courseId }, select: { id: true, url: true, label: true, kind: true, active: true, lastError: true } }),
      prisma.courseKnowledgeVersion.findMany({ where: { courseId: args.courseId }, orderBy: { version: 'desc' }, take: 6, select: { id: true, version: true, status: true, summary: true, diff: true, rejectedReason: true, costUsd: true, createdAt: true } }),
      prisma.courseKnowledgeUpdateRun.findMany({ where: { courseId: args.courseId }, orderBy: { startedAt: 'desc' }, take: 6, select: { trigger: true, status: true, error: true, costUsd: true, startedAt: true } }),
    ]);
    if (!config) return { error: 'This course has no AI teacher agent.' };
    return { config, sources, versions, runs };
  },
};

const listAiProfiles: ReadTool = {
  kind: 'read',
  name: 'list_ai_profiles',
  description: 'IAKO assistant profiles (student-facing AI mentors): temperature, vision, active flag, and what each is assigned to.',
  argsHint: '{}',
  schema: z.object({}),
  async run() {
    const rows = await prisma.iakoAssistantProfile.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { id: true, name: true, active: true, temperature: true, visionEnabled: true, mentorTagline: true, assignments: { select: { liveTrainingId: true, digitalToolKey: true, mode: true } } },
    });
    return rows;
  },
};

const checkAiAssignments: ReadTool = {
  kind: 'read',
  name: 'check_ai_assignments',
  description: 'Checks the links between AI assistant profiles and digital tools / live trainings: inactive profiles still assigned, unknown tool keys, missing trainings, tools without an assistant.',
  argsHint: '{}',
  schema: z.object({}),
  async run() {
    const assignments = await prisma.iakoProfileAssignment.findMany({
      select: { id: true, digitalToolKey: true, liveTrainingId: true, profile: { select: { id: true, name: true, active: true } }, liveTraining: { select: { id: true, title: true } } },
    });
    const knownKeys = new Set(DIGITAL_TOOLS.map((t) => t.key));
    const problems: string[] = [];
    for (const a of assignments) {
      if (!a.profile.active) problems.push(`Profile "${a.profile.name}" is inactive but still assigned to ${a.digitalToolKey ?? `training ${a.liveTrainingId}`}.`);
      if (a.digitalToolKey && !knownKeys.has(a.digitalToolKey)) problems.push(`Assignment points to unknown tool key "${a.digitalToolKey}".`);
      if (a.liveTrainingId && !a.liveTraining) problems.push(`Assignment points to a missing live training ${a.liveTrainingId}.`);
    }
    const assignedKeys = new Set(assignments.map((a) => a.digitalToolKey).filter(Boolean));
    return { assignmentCount: assignments.length, problems, toolsWithoutAssistant: DIGITAL_TOOLS.filter((t) => !assignedKeys.has(t.key)).map((t) => t.key) };
  },
};

export const readTools: ReadTool[] = [salesReport, listCourses, getCourse, courseAgentStatus, listAiProfiles, checkAiAssignments];
