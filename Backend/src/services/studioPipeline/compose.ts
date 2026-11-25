/**
 * Studio pipeline — "trend -> command": turns one trend of today's brief
 * into a ready Georgian pipeline command (shown in the command box; the
 * admin still previews and runs it — nothing starts here).
 * Exports: composeCommandFromTrend, ComposeResult, templateCommand, mapTrendFormat.
 *
 * 1. mapTrendFormat: the trend's category/formats -> what our generators
 *    really make (category, pages per coloring book, set of 3), with a short
 *    Georgian note for every adjustment (e.g. GoodNotes -> printable PDF,
 *    300 pages -> 50).
 * 2. templateCommand: a deterministic command using the exact product words
 *    commandHints() reads, plus quality directives and Etsy/store hints.
 * 3. gpt-4o-mini (AI gateway 'mini') may polish the wording; its answer is
 *    accepted only if zod-valid AND it still reads back (commandHints) to the
 *    same count / product / pages — otherwise the template is used.
 */
import { z } from 'zod';
import { RunCost, writeJson } from '../productAgent/ai';
import { AgentCategoryKey, isAgentCategoryKey } from '../productAgent/categories';
import { COLORING_PAGES } from '../productAgent/formats/coloring';
import type { DailyTrend } from '../trendIntel/briefSchema';
import { commandHints, PRODUCT_WORDS } from './commandHints';
import { estimatePlan, PlanEstimate } from './estimate';

export interface ComposeResult {
  command: string;
  notes: string[];
  category: AgentCategoryKey;
  count: number;
  pageCount?: number;
  estimate: PlanEstimate;
  source: 'ai' | 'template';
}

const QUALITY: Partial<Record<AgentCategoryKey, string>> = {
  PRINTS: '3 შეხამებული ნახატის ნაკრები, 5 პროპორცია (2:3, 3:4, 4:5, A1–A5, 11×14), 300 DPI',
  COLORING_BOOK: 'სუფთა, დახურული შავი კონტურები თეთრზე, ჩრდილის გარეშე; Letter + A4 PDF, ვექტორული SVG/EPS/PDF',
  KIDS_WORKSHEETS: 'სუფთა სქელი კონტურები, ბავშვისთვის მარტივი ფორმები; დასაბეჭდი A4 PDF',
  PLANNERS: 'დასაბეჭდი PDF პლანერი, ერთიანი ბადე და შრიფტები, A4 და Letter',
  TSHIRT_PNG: 'გამჭვირვალე PNG 4500×5400, 300 DPI, მკაფიო სილუეტი',
  TOTE_PNG: 'გამჭვირვალე PNG 3600×3600, 300 DPI',
  MUG_WRAP: 'სუბლიმაციის შაბლონი 11oz (2700×1050) + 15oz (2850×1200), 300 DPI',
  STICKER_SHEET: '8–12 die-cut სტიკერი, თეთრი კიდე და ჭრის ხაზი, Letter + A4 ფურცლები, ვექტორული ფაილები',
};

const COMMON_QUALITY = 'ყველაზე მაღალი ხარისხი, დასაბეჭდად მზა 300 DPI, ერთიანი პალიტრა და ტიპოგრაფია, ტექსტის არტეფაქტების გარეშე, Vision QA შემოწმება, პრემიუმ მოკაპები და ვიდეო-პრევიუ';

/** Trend -> supported category / pages, with Georgian notes for each adjustment. */
export function mapTrendFormat(trend: Pick<DailyTrend, 'category' | 'formats' | 'bestsellerStructure' | 'name'>, override?: string): { category: AgentCategoryKey; pageCount?: number; notes: string[] } {
  const notes: string[] = [];
  const text = `${trend.name} ${trend.formats.join(' ')} ${trend.bestsellerStructure}`.toLowerCase();
  let category: AgentCategoryKey = override && isAgentCategoryKey(override) ? override : trend.category;
  // A "coloring" trend that talks about a book/many pages is a coloring book.
  if (!override && category === 'KIDS_WORKSHEETS' && /coloring\s*book|გასაფერადებელი\s*(ალბომ|წიგნ)|\b([2-9]\d|\d{3})\s*pages?\b/.test(text)) {
    category = 'COLORING_BOOK';
    notes.push('ტრენდი გასაფერადებელ წიგნს გულისხმობს — ვქმნით გასაფერადებელ ალბომს.');
  }
  if (/goodnotes|notability|hyperlink|ჰიპერლინკ|ipad|digital planner/.test(text) && category === 'PLANNERS') {
    notes.push('GoodNotes/ჰიპერლინკიან ციფრულ პლანერს ჯერ ვერ ვქმნით — იქნება დასაბეჭდი PDF პლანერი (შეიძლება GoodNotes-შიც გაიხსნას, ბმულების გარეშე).');
  }
  if (category === 'PLANNERS' && /\b\d{2,3}\s*pages?\b|\d{2,3}\s*გვერდ/.test(text)) {
    notes.push('პლანერის გვერდების რაოდენობას გენერატორი თავად არჩევს (4–7 ტიპის გვერდი, ორ ენაზე).');
  }
  let pageCount: number | undefined;
  if (category === 'COLORING_BOOK') {
    const nums = [...text.matchAll(/(\d{1,3})\s*(?:pages?|გვერდ)/g)].map((m) => Number(m[1])).filter((n) => n > 0);
    const wanted = nums.length ? Math.max(...nums) : 30;
    pageCount = Math.min(COLORING_PAGES.max, Math.max(COLORING_PAGES.min, wanted));
    if (wanted > COLORING_PAGES.max) notes.push(`ტრენდი ${wanted} გვერდს ახსენებს — ერთ ალბომში მაქსიმუმ ${COLORING_PAGES.max} გვერდია, ამიტომ ${pageCount}.`);
  }
  if (category === 'PRINTS' && /set of [2-9]|ნაკრებ/.test(text) && !/set of 3/.test(text)) notes.push('ჩვენი პრინტები ყოველთვის 3-იანი ნაკრებია.');
  return { category, pageCount, notes };
}

const range = (r?: { min: number; max: number }, unit = '') => (r ? `${r.min}–${r.max}${unit}` : '');

export function templateCommand(trend: DailyTrend, count: number, category: AgentCategoryKey, pageCount?: number): string {
  const noun = PRODUCT_WORDS.find((w) => w.category === category)?.ka ?? 'პრინტი';
  const set = category === 'PRINTS' ? ' (3 ნახატის ნაკრები)' : '';
  const pages = pageCount ? `, თითო ${pageCount} გვერდით` : '';
  const price = [range(trend.priceUsd, ' USD'), range(trend.priceGel, ' ₾')].filter(Boolean).join(' / ');
  return [
    `შექმენი ${count} ${noun}${set}${pages} — თემა: „${trend.themeKa}“, სტილი: ${trend.styleName}. გაუშვი სრულ ციკლზე.`,
    `ხარისხი: ${[QUALITY[category], COMMON_QUALITY].filter(Boolean).join('; ')}.`,
    `ბესტსელერის სტრუქტურა: ${trend.bestsellerStructure}.`,
    `Etsy/მაღაზია: ${price ? `ფასი ${price}; ` : ''}ტეგები: ${trend.tags.slice(0, 13).join(', ')}.`,
    `რატომ: ${trend.why}`,
  ]
    .join('\n')
    .slice(0, 1900);
}

const aiSchema = z.object({ command: z.string().min(40).max(2000), notes: z.array(z.string().max(300)).max(5).default([]) });

export async function composeCommandFromTrend(
  trend: DailyTrend,
  opts: { count?: number; format?: string; useAi?: boolean } = {}
): Promise<ComposeResult & { costUsd: number }> {
  const count = Math.min(10, Math.max(1, Math.round(opts.count ?? 3)));
  const { category, pageCount, notes } = mapTrendFormat(trend, opts.format);
  const template = templateCommand(trend, count, category, pageCount);
  const estimate = estimatePlan({ count, category, pageCount });
  const cost = new RunCost();
  const base = { notes, category, count, ...(pageCount ? { pageCount } : {}), estimate };
  if (opts.useAi === false) return { command: template, source: 'template', costUsd: 0, ...base };
  try {
    const res = await writeJson(
      cost,
      `You polish a Georgian production command for CDC Studio's design agent. Keep it Georgian, professional and concise (max 8 lines).
HARD RULES: keep the first line's beginning EXACTLY "შექმენი ${count} ${PRODUCT_WORDS.find((w) => w.category === category)?.ka}"${pageCount ? `, keep "${pageCount} გვერდით"` : ''}, keep "გაუშვი სრულ ციკლზე", keep every quality directive, the price and all tags. Do not add products, formats, page counts or features that are not in the draft. No emojis.
Return JSON {"command": string, "notes": string[] (0-2 short Georgian notes for the admin, optional)}.`,
      `Draft:\n${template}\n\nTrend: ${trend.name} — ${trend.why}`,
      aiSchema,
      { tier: 'mini', priority: 'interactive', label: 'studio:compose-command' }
    );
    // Accept the polished text only if it still reads back the same.
    const h = commandHints(res.command);
    const same = h.count === count && h.category === category && (pageCount === undefined || h.pageCount === pageCount) && /სრულ ციკლზე/.test(res.command);
    if (same) return { command: res.command.trim(), source: 'ai', costUsd: cost.usd, ...base, notes: [...notes, ...(res.notes ?? [])] };
    console.warn('[studio-pipeline] composed command changed count/product/pages — using the template');
  } catch (err) {
    console.warn('[studio-pipeline] compose via AI failed, using the template:', err instanceof Error ? err.message : err);
  }
  return { command: template, source: 'template', costUsd: cost.usd, ...base };
}

