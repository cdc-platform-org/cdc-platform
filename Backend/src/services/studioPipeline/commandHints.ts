/**
 * Studio pipeline — deterministic reading of the parts of a command that
 * must never be guessed: how many products, which product type, pages per
 * coloring book. Used by parseCommand (./plan.ts) to override the model's
 * reading when the words are unambiguous, and by the trend composer
 * (./compose.ts) whose commands always use these exact words.
 * Exports: PRODUCT_WORDS, commandHints, CommandHints.
 */
import { AgentCategoryKey } from '../productAgent/categories';

/** Georgian noun the composer writes for each category + the patterns that recognise it (KA and EN). Order matters: specific before general. */
export const PRODUCT_WORDS: Array<{ category: AgentCategoryKey; ka: string; re: RegExp }> = [
  { category: 'COLORING_BOOK', ka: 'გასაფერადებელი ალბომი', re: /გასაფერადებელი\s+(ალბომ|წიგნ)|coloring\s+book/i },
  { category: 'STICKER_SHEET', ka: 'სტიკერების ფურცელი', re: /სტიკერ|sticker/i },
  { category: 'TSHIRT_PNG', ka: 'მაისურის დიზაინი', re: /მაისურ|t-?shirt|tee\b/i },
  { category: 'MUG_WRAP', ka: 'ჭიქის დიზაინი', re: /ჭიქ|\bmug/i },
  { category: 'TOTE_PNG', ka: 'ტოტ-ჩანთის დიზაინი', re: /ტოტ|\btote/i },
  { category: 'PLANNERS', ka: 'პლანერი', re: /პლანერ|planner|ტრეკერ|tracker/i },
  { category: 'INVITATIONS', ka: 'მოსაწვევი', re: /მოსაწვევ|invitation/i },
  { category: 'CV_TEMPLATES', ka: 'CV-ის შაბლონი', re: /\bcv\b|რეზიუმე|resume/i },
  { category: 'VECTOR_LOGOS', ka: 'ლოგოს შაბლონი', re: /ლოგო|\blogo/i },
  { category: 'BUSINESS_TEMPLATES', ka: 'ბიზნეს-შაბლონი', re: /ბიზნეს|business\s+template|ფლაერ|flyer|მენიუ|menu/i },
  { category: 'EXAM_PREP', ka: 'მოსამზადებელი მასალა', re: /გამოცდ|exam/i },
  { category: 'KIDS_WORKSHEETS', ka: 'საბავშვო სამუშაო ფურცელი', re: /სამუშაო\s+ფურცელ|worksheet|გასაფერადებელი\s+(ფურცელ|გვერდ)|coloring\s+pages?/i },
  { category: 'PRINTS', ka: 'პრინტი', re: /პრინტ|ნახატ|wall\s*art|\bprints?\b|gallery\s+wall/i },
];

export interface CommandHints {
  count?: number;
  category?: AgentCategoryKey;
  pageCount?: number;
}

export function commandHints(text: string): CommandHints {
  const t = text.normalize('NFC');
  const out: CommandHints = {};
  // "შექმენი 5 …" / "make 5 …" — the first number before the product word.
  const count = t.match(/(?:შექმენი|გააკეთე|create|make)\s+(\d{1,2})\b/i);
  if (count) out.count = Number(count[1]);
  const pages = t.match(/(\d{1,3})\s*(?:გვერდით|გვერდიან|გვერდი|pages?\b)/i);
  if (pages) out.pageCount = Number(pages[1]);
  // Only the product phrase right after the count is trusted (quality
  // directives later in the command mention other words).
  const head = count ? t.slice(count.index ?? 0, (count.index ?? 0) + 120) : t.slice(0, 120);
  // The product word that appears FIRST wins (theme words come after it).
  let best: { category: AgentCategoryKey; at: number } | null = null;
  for (const w of PRODUCT_WORDS) {
    const m = head.match(w.re);
    if (m && m.index !== undefined && (!best || m.index < best.at)) best = { category: w.category, at: m.index };
  }
  if (best) out.category = best.category;
  return out;
}
