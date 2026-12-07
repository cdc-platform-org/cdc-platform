/**
 * Service (AIA). Exports: AiaAnalytics, AiaRange, parseAiaRange, getAiaAnalytics, aiaAnalyticsCsv.
 * Numbers for Admin -> AIA -> Analytics, read from existing tables (no new tracking):
 *  - funnel: distinct people who did each step INSIDE the date range (registered -> diagnostic -> syllabus -> exam -> certificate).
 *    It is an activity funnel, not a cohort: someone who registered last month and takes the exam today counts at the exam step only.
 *  - DAU / WAU / MAU: distinct visitors in the last 1 / 7 / 30 days up to the range end (self-hosted tracker, analytics_events).
 *  - languages: distinct visitors by site language (ka / en / other) inside the range.
 * QR scan counts are not here: QR codes link straight to their target, so scans are not observable yet.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

export interface AiaRange { from: Date; to: Date } // [from, to) in UTC
const DAY = 86_400_000;

export function parseAiaRange(fromRaw: unknown, toRaw: unknown, now = new Date()): AiaRange | null {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const toStr = typeof toRaw === 'string' && toRaw ? toRaw : now.toISOString().slice(0, 10);
  const fromStr = typeof fromRaw === 'string' && fromRaw ? fromRaw : new Date(Date.parse(toStr) - 29 * DAY).toISOString().slice(0, 10);
  if (!day.test(fromStr) || !day.test(toStr)) return null;
  const from = new Date(`${fromStr}T00:00:00.000Z`);
  const to = new Date(Date.parse(`${toStr}T00:00:00.000Z`) + DAY); // inclusive end day
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 366 * DAY) return null;
  return { from, to };
}

export interface AiaAnalytics {
  range: { from: string; to: string };
  funnel: { key: 'registered' | 'diagnostic' | 'syllabus' | 'exam' | 'certificate'; people: number }[];
  examPassed: number;
  active: { dau: number; wau: number; mau: number };
  languages: { ka: number; en: number; other: number };
  daily: { day: string; visitors: number }[];
}

type Count = { n: bigint }[];
const num = (rows: Count) => Number(rows[0]?.n ?? 0);

export async function getAiaAnalytics(range: AiaRange): Promise<AiaAnalytics> {
  const { from, to } = range;
  const visitor = Prisma.sql`COALESCE("visitorId", "dailyVisitor")`;
  const activeSince = (days: number) => new Date(to.getTime() - days * DAY);
  const active = (d: number) => prisma.$queryRaw<Count>`SELECT COUNT(DISTINCT ${visitor}) AS n FROM analytics_events WHERE "createdAt" >= ${activeSince(d)} AND "createdAt" < ${to}`;
  const [registered, diagnostic, syllabus, exam, examPassed, certificate, dau, wau, mau, langs, daily] = await Promise.all([
    prisma.user.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.$queryRaw<Count>`SELECT COUNT(DISTINCT "userId") AS n FROM skill_test_attempts WHERE "completedAt" >= ${from} AND "completedAt" < ${to}`,
    prisma.$queryRaw<Count>`SELECT COUNT(DISTINCT "userId") AS n FROM personal_courses WHERE "createdAt" >= ${from} AND "createdAt" < ${to}`,
    prisma.$queryRaw<Count>`SELECT COUNT(DISTINCT "userId") AS n FROM exam_attempts WHERE "completedAt" >= ${from} AND "completedAt" < ${to}`,
    prisma.$queryRaw<Count>`SELECT COUNT(DISTINCT "userId") AS n FROM exam_attempts WHERE passed = true AND "completedAt" >= ${from} AND "completedAt" < ${to}`,
    prisma.$queryRaw<Count>`SELECT COUNT(DISTINCT "userId") AS n FROM course_certificates WHERE "issuedAt" >= ${from} AND "issuedAt" < ${to}`,
    active(1), active(7), active(30),
    prisma.$queryRaw<{ locale: string | null; n: bigint }[]>`SELECT locale, COUNT(DISTINCT ${visitor}) AS n FROM analytics_events WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY locale`,
    prisma.$queryRaw<{ day: string; n: bigint }[]>`SELECT to_char("createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, COUNT(DISTINCT ${visitor}) AS n FROM analytics_events WHERE "createdAt" >= ${from} AND "createdAt" < ${to} GROUP BY 1 ORDER BY 1`,
  ]);
  const languages = { ka: 0, en: 0, other: 0 };
  for (const row of langs) {
    const key = row.locale === 'ka' ? 'ka' : row.locale === 'en' ? 'en' : 'other';
    languages[key] += Number(row.n); // one visitor can appear under two locales: the buckets are per-language reach, not a partition
  }
  return {
    range: { from: from.toISOString().slice(0, 10), to: new Date(to.getTime() - DAY).toISOString().slice(0, 10) },
    funnel: [
      { key: 'registered', people: registered },
      { key: 'diagnostic', people: num(diagnostic) },
      { key: 'syllabus', people: num(syllabus) },
      { key: 'exam', people: num(exam) },
      { key: 'certificate', people: num(certificate) },
    ],
    examPassed: num(examPassed),
    active: { dau: num(dau), wau: num(wau), mau: num(mau) },
    languages,
    daily: daily.map((d) => ({ day: d.day, visitors: Number(d.n) })),
  };
}

// CSV cells that start with = + - @ are prefixed so a spreadsheet never runs them as formulas (all values here are numbers/our own labels, but be safe).
const cell = (v: string | number) => { const s = String(v); return /^[=+\-@]/.test(s) ? `'${s}` : /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function aiaAnalyticsCsv(a: AiaAnalytics): string {
  const rows: (string | number)[][] = [['section', 'key', 'value'], ['range', 'from', a.range.from], ['range', 'to', a.range.to]];
  for (const f of a.funnel) rows.push(['funnel', f.key, f.people]);
  rows.push(['funnel', 'exam_passed', a.examPassed]);
  rows.push(['active', 'dau', a.active.dau], ['active', 'wau', a.active.wau], ['active', 'mau', a.active.mau]);
  rows.push(['language', 'ka', a.languages.ka], ['language', 'en', a.languages.en], ['language', 'other', a.languages.other]);
  for (const d of a.daily) rows.push(['daily_visitors', d.day, d.visitors]);
  return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
