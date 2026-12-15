/**
 * Studio pipeline — turns a free-text admin command (Georgian or English)
 * into a validated plan: how many products, which product-agent category,
 * which theme.
 * Exports: PipelinePlan, pipelinePlanSchema, parseCommand, normalizePlan.
 *
 * One 'main'-tier JSON call through the AI gateway. The model's output is
 * never trusted as-is: count is clamped to 1–20 and an unknown category
 * falls back to wall-art prints. Runner: ./runner.ts.
 */
import { z } from 'zod';
import { gatewayChat, GatewayPriority } from '../aiGateway';
import { clampPageCount } from '../productAgent/formats/coloring';
import { RunCost } from '../productAgent/ai';
import { AGENT_CATEGORIES, AGENT_CATEGORY_KEYS, AgentCategoryKey, isAgentCategoryKey } from '../productAgent/categories';
import { pickTrend } from '../trendIntel';
import { commandHints } from './commandHints';

export const MAX_ITEMS = 20;
export const DEFAULT_CATEGORY: AgentCategoryKey = 'PRINTS';

export const pipelinePlanSchema = z.object({
  count: z.number().int().min(1).max(MAX_ITEMS),
  category: z.enum(AGENT_CATEGORY_KEYS as [AgentCategoryKey, ...AgentCategoryKey[]]),
  theme: z.object({ en: z.string().trim().min(2).max(200), ka: z.string().trim().min(1).max(200) }),
  notes: z.string().max(1000).default(''),
  // Set when the theme came from today's trend brief (trendIntel/).
  trend: z
    .object({ day: z.string(), rank: z.number().int(), styleName: z.string(), tags: z.array(z.string()).max(13), bestsellerStructure: z.string() })
    .optional(),
  // Coloring books only: pages per book (10–50, default 30).
  pageCount: z.number().int().min(10).max(50).optional(),
});
export type PipelinePlan = z.infer<typeof pipelinePlanSchema>;

// What the model may return: loose, then normalised in code.
const aiPlanSchema = z.object({
  count: z.coerce.number().optional(),
  category: z.string().optional(),
  themeEn: z.string().default(''),
  themeKa: z.string().default(''),
  // The model sometimes returns notes as a list: join it instead of failing.
  notes: z.preprocess((v) => (Array.isArray(v) ? v.join('; ') : v == null ? undefined : v), z.string().optional()),
  // No explicit theme in the command, or it asks for "trending".
  useTrend: z.boolean().optional(),
  categoryGiven: z.boolean().optional(),
  pageCount: z.coerce.number().optional(),
});

export function normalizePlan(raw: z.input<typeof aiPlanSchema>): PipelinePlan {
  const count = Math.min(MAX_ITEMS, Math.max(1, Math.round(Number.isFinite(raw.count) ? (raw.count as number) : 1)));
  const category = raw.category && isAgentCategoryKey(raw.category) ? raw.category : DEFAULT_CATEGORY;
  return pipelinePlanSchema.parse({
    count,
    category,
    theme: { en: (raw.themeEn ?? '').trim().slice(0, 200), ka: (raw.themeKa ?? '').trim().slice(0, 200) },
    notes: String(raw.notes ?? '').trim().slice(0, 1000),
    ...(category === 'COLORING_BOOK' ? { pageCount: clampPageCount(raw.pageCount) } : {}),
  });
}

const SYSTEM = `You turn an admin's command for a digital-product studio into a JSON plan. The command may be in Georgian or English.
Categories (use the key):
${AGENT_CATEGORY_KEYS.map((k) => `- ${k}: ${AGENT_CATEGORIES[k].labelEn} / ${AGENT_CATEGORIES[k].labelKa}`).join('\n')}
Rules: "count" is how many products to make (1-${MAX_ITEMS}; default 1 if not said). "category" defaults to PRINTS (wall-art prints) when unclear; "პრინტი" means PRINTS.
"themeEn" is a short English art direction for the theme (styles and subjects only — never a named artist, brand or character). "themeKa" is the same theme as a short Georgian label.
"notes" holds any other wishes from the command (colours, audience, sizes), in English, or "".
"useTrend": true when the command names no concrete theme or asks for trending / popular / ტრენდული designs; then themeEn/themeKa may be "". "categoryGiven": true only if the command names the product type.
Phrases like "run the full cycle" / "სრულ ციკლზე" are not part of the theme.
Product words: "set of 3" / "gallery wall" / "პრინტი" -> PRINTS; "coloring book" / "გასაფერადებელი ალბომი" / "გასაფერადებელი წიგნი" -> COLORING_BOOK (single coloring pages/worksheets -> KIDS_WORKSHEETS); "t-shirt" / "მაისური" -> TSHIRT_PNG; "mug" / "ჭიქა" -> MUG_WRAP; "tote" / "ჩანთა" -> TOTE_PNG; "stickers" / "სტიკერები" -> STICKER_SHEET; "sewing pattern" / "საკერავი თარგი" / "თარგი" -> SEWING_PATTERN.
"pageCount": pages per coloring book when the command says so (e.g. "40 გვერდით" -> 40), else null. "count" is the number of products (books), not pages.
Return JSON only: {"count": number, "category": string, "themeEn": string, "themeKa": string, "notes": string, "pageCount": number|null, "useTrend": boolean, "categoryGiven": boolean}`;

// A command without a theme (or "trending") takes today's best trend for
// its category — or the overall top trend when no category was named.
// Without a fresh brief it falls back to a generic theme so the job can run.
export async function applyTrend(raw: z.infer<typeof aiPlanSchema>): Promise<PipelinePlan> {
  const noTheme = raw.themeEn.trim().length < 2 || !raw.themeKa.trim();
  if (!raw.useTrend && !noTheme) return normalizePlan(raw);
  const category = raw.categoryGiven && raw.category && isAgentCategoryKey(raw.category) ? raw.category : undefined;
  const trend = await pickTrend(category, { anyCategory: !category }).catch(() => null);
  if (!trend) {
    return normalizePlan({ ...raw, themeEn: noTheme ? 'current best-selling style for this category' : raw.themeEn, themeKa: noTheme ? 'ტრენდული სტილი' : raw.themeKa });
  }
  const plan = normalizePlan({ ...raw, category: category ?? trend.category, themeEn: trend.themeEn, themeKa: trend.themeKa });
  return {
    ...plan,
    trend: { day: trend.day, rank: trend.rank, styleName: trend.styleName, tags: trend.tags.slice(0, 13), bestsellerStructure: trend.bestsellerStructure },
  };
}

export async function parseCommand(command: string, priority: GatewayPriority = 'interactive'): Promise<{ plan: PipelinePlan; costUsd: number }> {
  const text = command.trim().slice(0, 2000);
  if (!text) throw new Error('Command is empty.');
  const cost = new RunCost();
  const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: text },
  ];
  // One repair round on a malformed answer; the gateway itself never retries
  // a successful-but-invalid response.
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await gatewayChat({ tier: 'main', messages, jsonMode: true, temperature: 0.2, maxOutputTokens: 400, priority, label: 'studio-pipeline:parse' });
    cost.addText(res.usage);
    let parsed: unknown;
    try {
      parsed = JSON.parse(res.content);
    } catch {
      parsed = undefined;
    }
    const check = aiPlanSchema.safeParse(parsed);
    if (check.success) {
      // Words that must not be guessed (count, product type, pages) are read
      // deterministically and win over the model when present.
      const h = commandHints(text);
      const raw = {
        ...check.data,
        ...(h.count ? { count: h.count } : {}),
        ...(h.category ? { category: h.category, categoryGiven: true } : {}),
        ...(h.pageCount ? { pageCount: h.pageCount } : {}),
      };
      return { plan: await applyTrend(raw), costUsd: cost.usd };
    }
    if (attempt === 2) throw new Error('Could not understand the command. Try naming the number of products and the theme.');
    messages.push({ role: 'assistant', content: res.content });
    messages.push({ role: 'user', content: `That JSON is invalid (${check.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}). Return the full corrected JSON only.` });
  }
  throw new Error('unreachable');
}
