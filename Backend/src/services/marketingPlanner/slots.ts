/**
 * Marketing planner — pure slot rules shared by the weekly plan and the
 * "+ one post" buttons: which days of a week are still open, and checking /
 * topping up the model's slot list in code.
 * Exports: SlotKey, slotKey, firstOpenDay, acceptSlots, fillMissingSlots.
 *
 * The model proposes slots (agent.ts planWeek); this file decides what is
 * kept. It used to drop bad slots without replacing them, so asking for 3
 * Facebook posts could give 1–2 when the model put two posts on one day.
 */
import type { Platform, PlannedSlot } from './agent';

const DAY = 86_400_000;
// Post hours the admin's audience reads most (Tbilisi time).
const SPARE_HOURS = [19, 12, 21, 13, 20];

export type SlotKey = `${Platform}:${number}`;
export const slotKey = (platform: Platform, dayIndex: number): SlotKey => `${platform}:${dayIndex}`;

/**
 * First dayIndex (0 = Monday) a new post may use: 0 for a future week,
 * tomorrow for the running week (today's best hours may already be gone),
 * 7 (= none left) for a past week.
 */
export function firstOpenDay(weekStart: Date, now = new Date()): number {
  if (now.getTime() < weekStart.getTime()) return 0;
  return Math.min(7, Math.floor((now.getTime() - weekStart.getTime()) / DAY) + 1);
}

export interface SlotRules {
  want: Record<Platform, number>;
  // Platform-days already holding a planner post (kept posts, or posts of the week when appending).
  taken: Set<SlotKey>;
  minDay: number;
  productIds: Set<string>;
}

/** The model's slots that pass the checks: known product, open day, per-platform count, one per platform per day. */
export function acceptSlots(proposed: PlannedSlot[], rules: SlotRules): PlannedSlot[] {
  const used = new Set(rules.taken);
  const counts: Record<Platform, number> = { FACEBOOK: 0, INSTAGRAM: 0 };
  const out: PlannedSlot[] = [];
  for (const p of proposed) {
    if (!rules.productIds.has(p.productId)) continue;
    if (p.dayIndex < rules.minDay || p.dayIndex > 6) continue;
    if (counts[p.platform] >= rules.want[p.platform]) continue;
    const key = slotKey(p.platform, p.dayIndex);
    if (used.has(key)) continue;
    used.add(key);
    counts[p.platform] += 1;
    out.push(p);
  }
  return out;
}

/**
 * Tops `accepted` up to `want` per platform with code-chosen slots: free days
 * first, then (when every open day already has a post on that platform —
 * possible when appending) the least-loaded day at a different hour.
 * Products: the best-ranked candidates not yet used this run. `defaultAngle`
 * gives the angle the caption writer gets for a filled slot.
 */
export function fillMissingSlots(
  accepted: PlannedSlot[],
  rules: SlotRules & { rankedProductIds: string[]; defaultHour: number; usedProductIds?: Set<string> },
  defaultAngle: (productId: string, platform: Platform) => string
): PlannedSlot[] {
  const out = [...accepted];
  if (rules.minDay > 6 || rules.rankedProductIds.length === 0) return out;
  const used = new Set<string>([...rules.taken, ...out.map((s) => slotKey(s.platform, s.dayIndex))]);
  const load = new Map<SlotKey, number>();
  for (const k of used) load.set(k as SlotKey, 1);
  const productsUsed = new Set([...(rules.usedProductIds ?? []), ...out.map((s) => s.productId)]);
  const hoursOn = (day: number) => out.filter((s) => s.dayIndex === day).map((s) => s.hour);

  for (const platform of ['FACEBOOK', 'INSTAGRAM'] as const) {
    let have = out.filter((s) => s.platform === platform).length;
    while (have < rules.want[platform]) {
      const days = Array.from({ length: 7 - rules.minDay }, (_, i) => rules.minDay + i);
      // Spread: prefer the free day farthest from this platform's other posts' days.
      const mine = out.filter((s) => s.platform === platform).map((s) => s.dayIndex);
      const free = days.filter((d) => !used.has(slotKey(platform, d)));
      const pool = free.length ? free : days;
      const score = (d: number) => (load.get(slotKey(platform, d)) ?? 0) * 100 - (mine.length ? Math.min(...mine.map((m) => Math.abs(m - d))) : 0);
      const day = pool.reduce((best, d) => (score(d) < score(best) ? d : best), pool[0]);
      const taken = hoursOn(day);
      const hour = [rules.defaultHour, ...SPARE_HOURS].find((h) => !taken.includes(h)) ?? rules.defaultHour;
      const productId = rules.rankedProductIds.find((id) => !productsUsed.has(id)) ?? rules.rankedProductIds[have % rules.rankedProductIds.length];
      productsUsed.add(productId);
      const key = slotKey(platform, day);
      used.add(key);
      load.set(key, (load.get(key) ?? 0) + 1);
      out.push({ productId, platform, dayIndex: day, hour, angle: defaultAngle(productId, platform) });
      have += 1;
    }
  }
  return out;
}
