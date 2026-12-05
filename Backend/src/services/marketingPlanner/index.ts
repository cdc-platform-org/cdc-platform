/**
 * Marketing planner — runner: plans a week of Facebook/Instagram posts as
 * DRAFTs, adds single posts / matched FB+IG pairs on demand, rewrites a single
 * post on request, and the weekly auto-plan hook.
 * Exports: plannerStatus, PlannerError, planWeekPosts, addPosts, AddPlatform,
 * matchPair, rewritePost, runWeeklyAutoPlan, plus settings/composeCaption re-exports.
 *
 * The planner only counts, replaces and plans around its own posts (source
 * PLANNER). CMO and studio-pipeline posts live in the same table and week but
 * are never deleted here and don't use up the weekly quota; their days are
 * only avoided. AI steps: ./agent.ts · slot rules: ./slots.ts.
 */
import { prisma } from '../../lib/prisma';
import { isAzureOpenAiConfigured } from '../ai/azureOpenAiService';
import { RunCost } from '../productAgent/ai';
import { Platform, PlannedSlot, planWeek, writePost } from './agent';
import { loadCandidates, productUrl, ProductCandidate } from './candidates';
import { getPlannerSettings, MarketingPlannerSettingsView, nextWeekStart, slotTime, TBILISI_OFFSET_HOURS } from './settings';
import { fillMissingSlots, firstOpenDay, SlotKey, slotKey } from './slots';

export { composeCaption } from './agent';
export { firstOpenDay } from './slots';
export { getPlannerSettings, updatePlannerSettings, settingsUpdateSchema, nextWeekStart, weekStartTbilisi } from './settings';

export class PlannerError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'PlannerError';
  }
}

// One planning job at a time per instance; a week plan is ~7 model calls
// (1–2 minutes), so the route starts it in the background and the page polls.
const state: { busy: boolean; lastError: string | null; lastFinishedAt: Date | null; lastCostUsd: number } = {
  busy: false,
  lastError: null,
  lastFinishedAt: null,
  lastCostUsd: 0,
};

export function plannerStatus() {
  return { ...state, configured: isAzureOpenAiConfigured() };
}

type WeekPost = { status: string; platform: string; source: string; mediaType: string; scheduledAt: Date; productId: string | null };
const WEEK_POST_FIELDS = { status: true, platform: true, source: true, mediaType: true, scheduledAt: true, productId: true } as const;

// Platform-days already holding a live post of the week (any source, stories
// aside), so new planner posts don't land on the same platform-day.
export function takenDays(weekStart: Date, posts: WeekPost[]): Set<SlotKey> {
  const out = new Set<SlotKey>();
  for (const p of posts) {
    if (p.status === 'REJECTED' || p.mediaType === 'STORY') continue;
    if (p.platform !== 'FACEBOOK' && p.platform !== 'INSTAGRAM') continue;
    const day = Math.floor((p.scheduledAt.getTime() - weekStart.getTime()) / 86_400_000);
    if (day >= 0 && day <= 6) out.add(slotKey(p.platform, day));
  }
  return out;
}

// Angle for a slot the model left out and code filled in (slots.ts).
const fallbackAngle = (byId: Map<string, ProductCandidate>) => (id: string) => {
  const c = byId.get(id);
  return c ? `${c.title}: მთავარი სარგებელი მყიდველისთვის და ვისთვის არის ეს პროდუქტი.` : '';
};

// Shared runner for the week plan and the "+ post" buttons: one AI job at a
// time, errors land in plannerStatus().lastError, cost is recorded.
function runJob(label: string, work: (cost: RunCost) => Promise<void>): Promise<void> {
  if (!isAzureOpenAiConfigured()) throw new PlannerError('Azure OpenAI is not configured.', 501);
  if (state.busy) throw new PlannerError('The agent is already planning — wait a minute.', 409);
  state.busy = true;
  state.lastError = null;
  return (async () => {
    const cost = new RunCost();
    try {
      await work(cost);
    } catch (err) {
      state.lastError = err instanceof Error ? err.message : String(err);
      console.error(`[marketing-planner] ${label} failed:`, state.lastError);
    } finally {
      state.busy = false;
      state.lastFinishedAt = new Date();
      state.lastCostUsd = cost.usd;
    }
  })();
}

// Writes the caption of every slot (the slow part) before any DB write, so a
// failure halfway leaves the week untouched.
async function writeRows(cost: RunCost, settings: MarketingPlannerSettingsView, slots: PlannedSlot[], byId: Map<string, ProductCandidate>, weekStart: Date) {
  const rows = [];
  for (const s of slots) {
    const product = byId.get(s.productId)!;
    const before = cost.usd;
    const post = await writePost(cost, settings, product, s.platform, s.angle);
    rows.push({
      platform: s.platform,
      productId: product.id,
      weekStart,
      scheduledAt: slotTime(weekStart, s.dayIndex, s.hour),
      angle: s.angle,
      caption: post.caption,
      hashtags: post.hashtags,
      productUrl: product.url,
      imageUrl: product.imageUrl,
      costUsd: cost.usd - before,
    });
  }
  return rows;
}

/**
 * Plans the week starting at `weekStart` (Monday 00:00 Tbilisi). Refuses if
 * the week already has planner posts, unless `replaceDrafts` — then only the
 * planner's DRAFTs are replaced; its approved/published posts stay and count
 * toward the weekly numbers. The running week is planned from tomorrow on.
 */
export function planWeekPosts(weekStart: Date, replaceDrafts: boolean, now = new Date()): Promise<void> {
  return runJob('planning', async (cost) => {
    const existing: WeekPost[] = await prisma.marketingPost.findMany({ where: { weekStart }, select: WEEK_POST_FIELDS });
    const mine = existing.filter((p) => p.source === 'PLANNER');
    if (mine.length > 0 && !replaceDrafts) throw new PlannerError('This week already has posts.', 409);
    const survivors = existing.filter((p) => !(p.source === 'PLANNER' && p.status === 'DRAFT'));
    const kept = mine.filter((p) => p.status === 'APPROVED' || p.status === 'PUBLISHED');

    const base = await getPlannerSettings();
    const keptOn = (pl: string) => kept.filter((k) => k.platform === pl).length;
    const settings = {
      ...base,
      facebookPerWeek: Math.max(0, base.facebookPerWeek - keptOn('FACEBOOK')),
      instagramPerWeek: Math.max(0, base.instagramPerWeek - keptOn('INSTAGRAM')),
    };
    const minDay = firstOpenDay(weekStart, now);
    if (minDay > 6) throw new PlannerError('No days left in this week.');
    const candidates = await loadCandidates();
    if (candidates.length === 0) throw new PlannerError('No approved products with an image to promote.');
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const taken = takenDays(weekStart, survivors);
    const proposed = await planWeek(cost, settings, candidates, weekStart, { taken, minDay });
    // The model regularly returns fewer slots than asked (or two on one day,
    // which are dropped); code tops the plan up to the requested numbers.
    const slots = fillMissingSlots(
      proposed,
      {
        want: { FACEBOOK: settings.facebookPerWeek, INSTAGRAM: settings.instagramPerWeek },
        taken,
        minDay,
        productIds: new Set(byId.keys()),
        rankedProductIds: candidates.map((c) => c.id),
        defaultHour: settings.postHourTbilisi,
      },
      fallbackAngle(byId)
    );
    const rows = await writeRows(cost, settings, slots, byId, weekStart);
    await prisma.$transaction([
      prisma.marketingPost.deleteMany({ where: { weekStart, status: 'DRAFT', source: 'PLANNER' } }),
      prisma.marketingPost.createMany({ data: rows }),
    ]);
    const fb = rows.filter((r) => r.platform === 'FACEBOOK').length;
    console.log(
      `[marketing-planner] planned ${rows.length} posts (FB ${fb}, IG ${rows.length - fb}; model gave ${proposed.length}) for ${weekStart.toISOString()} (kept ${kept.length}), cost $${cost.usd.toFixed(3)}`
    );
  });
}

export type AddPlatform = 'facebook' | 'instagram' | 'both';

/**
 * "+ Facebook / + Instagram / + both" buttons: adds one draft, or a matched
 * FB + IG pair about one product, to the week next to what is already there.
 * Nothing is deleted or replaced, and the weekly numbers don't limit it.
 */
export function addPosts(weekStart: Date, platform: AddPlatform, now = new Date()): Promise<void> {
  return runJob(`add ${platform}`, async (cost) => {
    const minDay = firstOpenDay(weekStart, now);
    if (minDay > 6) throw new PlannerError('No days left in this week.');
    const existing: WeekPost[] = await prisma.marketingPost.findMany({ where: { weekStart }, select: WEEK_POST_FIELDS });
    const base = await getPlannerSettings();
    const want = { FACEBOOK: platform === 'instagram' ? 0 : 1, INSTAGRAM: platform === 'facebook' ? 0 : 1 };
    const settings = { ...base, facebookPerWeek: want.FACEBOOK, instagramPerWeek: want.INSTAGRAM };
    // Products already in this week's posts go last, so a new post is about something new when possible.
    const inWeek = new Set(existing.filter((p) => p.status !== 'REJECTED' && p.productId).map((p) => p.productId!));
    const all = await loadCandidates();
    const candidates = [...all.filter((c) => !inWeek.has(c.id)), ...all.filter((c) => inWeek.has(c.id))];
    if (candidates.length === 0) throw new PlannerError('No approved products with an image to promote.');
    const byId = new Map(candidates.map((c) => [c.id, c]));
    const taken = takenDays(weekStart, existing);
    const pair = platform === 'both';
    const proposed = await planWeek(cost, settings, candidates, weekStart, { taken, minDay, pair });
    let slots = fillMissingSlots(
      proposed,
      {
        want,
        taken,
        minDay,
        productIds: new Set(byId.keys()),
        rankedProductIds: candidates.map((c) => c.id),
        defaultHour: base.postHourTbilisi,
        usedProductIds: inWeek,
      },
      fallbackAngle(byId)
    );
    if (pair) slots = matchPair(slots);
    const rows = await writeRows(cost, settings, slots, byId, weekStart);
    await prisma.marketingPost.createMany({ data: rows });
    console.log(`[marketing-planner] added ${rows.length} ${platform} post(s) to ${weekStart.toISOString()}, cost $${cost.usd.toFixed(3)}`);
  });
}

// A pair is one product and one angle; Instagram goes out the same day as Facebook.
export function matchPair(slots: PlannedSlot[]): PlannedSlot[] {
  const fb = slots.find((s) => s.platform === 'FACEBOOK');
  if (!fb) return slots;
  return slots.map((s) => (s.platform === 'INSTAGRAM' ? { ...s, productId: fb.productId, angle: fb.angle, dayIndex: fb.dayIndex } : s));
}

// Rewrites one DRAFT's text (optionally with the admin's feedback). Synchronous:
// a single model call.
export async function rewritePost(id: string, feedback?: string) {
  if (!isAzureOpenAiConfigured()) throw new PlannerError('Azure OpenAI is not configured.', 501);
  const post = await prisma.marketingPost.findUnique({ where: { id } });
  if (!post) throw new PlannerError('Post not found.', 404);
  if (post.status !== 'DRAFT') throw new PlannerError('Only drafts can be rewritten.');
  if (!post.productId) throw new PlannerError('The product of this post no longer exists.');
  const p = await prisma.digitalProduct.findUnique({ where: { id: post.productId } });
  if (!p) throw new PlannerError('The product of this post no longer exists.');
  const product: ProductCandidate = {
    id: p.id,
    title: p.title,
    description: p.description.slice(0, 600),
    category: p.category,
    priceGel: p.price / 100,
    oldPriceGel: null,
    highlight: p.highlight,
    salesCount: p.salesCount,
    isNew: false,
    imageUrl: p.imageUrl,
    url: productUrl(p.id),
  };
  // Use the live price (a sale may have started since planning).
  const live = (await loadCandidates()).find((c) => c.id === p.id);
  const cost = new RunCost();
  const res = await writePost(cost, await getPlannerSettings(), live ?? product, post.platform as Platform, post.angle, feedback?.slice(0, 500));
  return prisma.marketingPost.update({
    where: { id },
    data: { caption: res.caption, hashtags: res.hashtags, originalCaption: null, costUsd: post.costUsd + cost.usd },
  });
}

// Called hourly by server.ts. On Fridays from 10:00 Tbilisi, plans next week
// once if the switch is on and the week has no planner posts yet. (CMO and
// studio posts don't count: they used to block the weekly plan entirely.)
export async function runWeeklyAutoPlan(now = new Date()): Promise<void> {
  const local = new Date(now.getTime() + TBILISI_OFFSET_HOURS * 3_600_000);
  if (local.getUTCDay() !== 5 || local.getUTCHours() < 10) return;
  const settings = await getPlannerSettings();
  if (!settings.enabled || state.busy || !isAzureOpenAiConfigured()) return;
  const week = nextWeekStart(now);
  const count = await prisma.marketingPost.count({ where: { weekStart: week, source: 'PLANNER' } });
  if (count > 0) return;
  await planWeekPosts(week, false, now);
}
