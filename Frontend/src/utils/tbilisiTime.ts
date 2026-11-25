// Tbilisi-time formatting for the admin marketing planner: every post time is
// shown in Asia/Tbilisi (UTC+4, no DST) with an explicit "(თბილისი)" label,
// whatever the admin's browser timezone is. Used by
// src/components/admin/marketingPlanner/PlannerPostCard.tsx.
// Tested with `node --test src/utils/__tests__/tbilisiTime.test.ts`.
export const TBILISI_TZ = 'Asia/Tbilisi';

/** "1 დეკემბერი, 2026, 01:00 (თბილისი)" */
export function formatTbilisi(iso: string | Date, opts: { weekday?: boolean; year?: boolean } = {}): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const text = d.toLocaleString('ka-GE', {
    timeZone: TBILISI_TZ,
    ...(opts.weekday ? { weekday: 'long' } : {}),
    day: 'numeric',
    month: 'long',
    ...(opts.year === false ? {} : { year: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return `${text} (თბილისი)`;
}
