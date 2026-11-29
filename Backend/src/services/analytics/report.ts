// Read side of self-hosted site analytics, for the admin "Traffic" tab.
// Visitors = distinct `dailyVisitor` hashes (unique per UTC day, so a range
// total is "visitor-days" — the same person on two days counts twice; this is
// stated in the UI). Flows and per-session history use only rows that carry a
// sessionId, i.e. visitors who accepted analytics cookies.
import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

const since = (days: number) => new Date(Date.now() - days * 86400000);
const num = (v: unknown) => Number(v ?? 0);

export async function getTrafficReport(days: number) {
  const from = since(days);
  const [totals, daily, pages, courseRows, referrers, devices, flows] = await Promise.all([
    prisma.$queryRaw<{ visitors: bigint; views: bigint; clicks: bigint; sessions: bigint; users: bigint }[]>(Prisma.sql`
      SELECT COUNT(DISTINCT "dailyVisitor") AS visitors,
             COUNT(*) FILTER (WHERE type = 'page_view') AS views,
             COUNT(*) FILTER (WHERE type = 'click') AS clicks,
             COUNT(DISTINCT "sessionId") AS sessions,
             COUNT(DISTINCT "userId") AS users
      FROM analytics_events WHERE "createdAt" >= ${from}`),
    prisma.$queryRaw<{ day: Date; visitors: bigint; views: bigint; clicks: bigint }[]>(Prisma.sql`
      SELECT date_trunc('day', "createdAt") AS day,
             COUNT(DISTINCT "dailyVisitor") AS visitors,
             COUNT(*) FILTER (WHERE type = 'page_view') AS views,
             COUNT(*) FILTER (WHERE type = 'click') AS clicks
      FROM analytics_events WHERE "createdAt" >= ${from}
      GROUP BY 1 ORDER BY 1`),
    prisma.$queryRaw<{ path: string; views: bigint; visitors: bigint }[]>(Prisma.sql`
      SELECT path, COUNT(*) AS views, COUNT(DISTINCT "dailyVisitor") AS visitors
      FROM analytics_events WHERE type = 'page_view' AND "createdAt" >= ${from}
      GROUP BY path ORDER BY views DESC LIMIT 20`),
    prisma.$queryRaw<{ courseId: string; views: bigint; clicks: bigint }[]>(Prisma.sql`
      SELECT "courseId",
             COUNT(*) FILTER (WHERE type = 'page_view') AS views,
             COUNT(*) FILTER (WHERE type = 'click') AS clicks
      FROM analytics_events WHERE "courseId" IS NOT NULL AND "createdAt" >= ${from}
      GROUP BY "courseId" ORDER BY views DESC, clicks DESC LIMIT 20`),
    prisma.$queryRaw<{ referrer: string; visitors: bigint }[]>(Prisma.sql`
      SELECT referrer, COUNT(DISTINCT "dailyVisitor") AS visitors
      FROM analytics_events WHERE referrer IS NOT NULL AND "createdAt" >= ${from}
      GROUP BY referrer ORDER BY visitors DESC LIMIT 10`),
    prisma.$queryRaw<{ device: string; visitors: bigint }[]>(Prisma.sql`
      SELECT device, COUNT(DISTINCT "dailyVisitor") AS visitors
      FROM analytics_events WHERE device IS NOT NULL AND "createdAt" >= ${from}
      GROUP BY device ORDER BY visitors DESC`),
    // Page-to-page transitions within one consented session.
    prisma.$queryRaw<{ fromPath: string; toPath: string; count: bigint }[]>(Prisma.sql`
      SELECT "fromPath", "toPath", COUNT(*) AS count FROM (
        SELECT path AS "fromPath",
               LEAD(path) OVER (PARTITION BY "sessionId" ORDER BY "createdAt") AS "toPath"
        FROM analytics_events
        WHERE type = 'page_view' AND "sessionId" IS NOT NULL AND "createdAt" >= ${from}
      ) t WHERE "toPath" IS NOT NULL AND "toPath" <> "fromPath"
      GROUP BY 1, 2 ORDER BY count DESC LIMIT 20`),
  ]);

  const courseIds = courseRows.map((r) => r.courseId);
  const [courses, enrollments] = courseIds.length
    ? await Promise.all([
        prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, title: true } }),
        prisma.courseEnrollment.groupBy({ by: ['courseId'], where: { courseId: { in: courseIds }, grantedAt: { gte: from } }, _count: { _all: true } }),
      ])
    : [[], []];
  const titleById = new Map(courses.map((c) => [c.id, c.title]));
  const enrolledById = new Map(enrollments.map((e) => [e.courseId, e._count._all]));

  const t = totals[0];
  return {
    days,
    totals: { visitors: num(t?.visitors), pageViews: num(t?.views), clicks: num(t?.clicks), consentedSessions: num(t?.sessions), signedInUsers: num(t?.users) },
    daily: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), visitors: num(d.visitors), pageViews: num(d.views), clicks: num(d.clicks) })),
    topPages: pages.map((p) => ({ path: p.path, views: num(p.views), visitors: num(p.visitors) })),
    topCourses: courseRows.map((c) => ({
      courseId: c.courseId, title: titleById.get(c.courseId) ?? null,
      views: num(c.views), clicks: num(c.clicks), enrollments: enrolledById.get(c.courseId) ?? 0,
    })),
    referrers: referrers.map((r) => ({ referrer: r.referrer, visitors: num(r.visitors) })),
    devices: devices.map((d) => ({ device: d.device, visitors: num(d.visitors) })),
    flows: flows.map((f) => ({ from: f.fromPath, to: f.toPath, count: num(f.count) })),
  };
}

/** Recent consented sessions (one row per visit), optionally for one user's email. */
export async function listTrafficSessions(days: number, email?: string) {
  const from = since(days);
  let userId: string | undefined;
  if (email) {
    const user = await prisma.user.findFirst({ where: { email }, select: { id: true } });
    if (!user) return [];
    userId = user.id;
  }
  const rows = await prisma.$queryRaw<{ sessionId: string; userId: string | null; events: bigint; first: Date; last: Date; device: string | null; entry: string }[]>(Prisma.sql`
    SELECT "sessionId", MAX("userId") AS "userId", COUNT(*) AS events,
           MIN("createdAt") AS first, MAX("createdAt") AS last, MAX(device) AS device,
           (ARRAY_AGG(path ORDER BY "createdAt"))[1] AS entry
    FROM analytics_events
    WHERE "sessionId" IS NOT NULL AND "createdAt" >= ${from}
      ${userId ? Prisma.sql`AND "userId" = ${userId}` : Prisma.empty}
    GROUP BY "sessionId" ORDER BY last DESC LIMIT 50`);
  const userIds = Array.from(new Set(rows.map((r) => r.userId).filter((v): v is string => !!v)));
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, name: true } }) : [];
  const userById = new Map(users.map((u) => [u.id, u]));
  return rows.map((r) => ({
    sessionId: r.sessionId, events: num(r.events), first: r.first, last: r.last, device: r.device, entry: r.entry,
    user: r.userId ? { email: userById.get(r.userId)?.email ?? null, name: userById.get(r.userId)?.name ?? null } : null,
  }));
}

/** The ordered action trail of one consented session. */
export async function getSessionTrail(sessionId: string) {
  const events = await prisma.analyticsEvent.findMany({
    where: { sessionId }, orderBy: { createdAt: 'asc' }, take: 300,
    select: { type: true, path: true, target: true, courseId: true, createdAt: true },
  });
  return events;
}
