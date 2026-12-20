/**
 * What a tutorial video is about: the AI tools (config/digitalTools.ts + the admin-edited Tool Catalog CMS, SiteContent
 * page "tool-catalog") and the Digital Store products. Gives the admin a searchable list and, for one chosen item, the
 * facts (title, description, features, price) the script drafter works from. Nothing here is written to the database.
 * The script and the render live in script.ts / render.ts; the HTTP layer is routes/admin/adminVideoTutorials.ts.
 */
import { prisma } from '../../lib/prisma';
import { DIGITAL_TOOLS } from '../../config/digitalTools';
import { customKey, getCustomItem, listCustomItems } from './customItems';
import { QR_PLANS, QR_PLAN_DAILY_LIMIT } from '../payments/qrCodeAccess';

export type TutorialItemKind = 'tool' | 'product' | 'custom';

export interface TutorialItemSummary { key: string; kind: TutorialItemKind; title: string; subtitle: string }

export interface TutorialItemFacts {
  key: string;
  kind: TutorialItemKind;
  title: { ka: string; en: string };
  description: { ka: string; en: string };
  features: { ka: string[]; en: string[] };
  pricing: { ka: string; en: string };
}

interface CatalogEntry {
  slug?: string;
  titleKa?: string; titleEn?: string; adminLabel?: string;
  descriptionKa?: string; descriptionEn?: string;
  subtitleKa?: string; subtitleEn?: string;
  featuresKa?: string[]; featuresEn?: string[];
  pricingLabelKa?: string; pricingLabelEn?: string;
}

const clean = (v: unknown, max = 600) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const cleanList = (v: unknown) => (Array.isArray(v) ? v.map((x) => clean(x, 200)).filter(Boolean).slice(0, 8) : []);

async function catalogEntries(): Promise<CatalogEntry[]> {
  const row = await prisma.siteContent.findUnique({ where: { page: 'tool-catalog' }, select: { content: true } });
  const tools = (row?.content as { tools?: CatalogEntry[] } | null)?.tools;
  return Array.isArray(tools) ? tools.filter((t) => t && typeof t.slug === 'string' && t.slug) : [];
}

/**
 * Tools that have no Digital Tool key but need a walkthrough, with facts that come from code, not from the editable catalog: the
 * LEGO QR generator's pricing is enforced by services/payments/qrCodeAccess.ts, so the script drafter (the AI prompt context) must
 * read the same numbers, never copy an old price from a CMS text.
 */
const lariText = (tetri: number) => String(tetri / 100);
const BUILT_IN_TOOLS: Record<string, { label: string; pricing: { ka: string; en: string }; features: { ka: string[]; en: string[] } }> = {
  'qr-generator': {
    label: 'LEGO QR Generator',
    pricing: {
      ka: `ბმულის QR კოდები უფასოა; ფოტოს, დოკუმენტის, ვიდეოსა და PDF-ის კოდები — ${lariText(QR_PLANS.monthly.priceTetri)} ₾ / თვე ან ${lariText(QR_PLANS.annual.priceTetri)} ₾ / წელი`,
      en: `Link QR codes are free; photo, document, video and PDF codes: ${lariText(QR_PLANS.monthly.priceTetri)} GEL / month or ${lariText(QR_PLANS.annual.priceTetri)} GEL / year`,
    },
    features: {
      ka: ['ბმულის QR კოდი ყველა ანგარიშისთვის უფასოა', `თვიური გეგმა: დღეში ${QR_PLAN_DAILY_LIMIT} უვადო კოდამდე, ფოტო, დოკუმენტი, ვიდეო და PDF`, 'წლიური გეგმა: იგივე ლიმიტი, უფრო ხელმისაწვდომი ფასი', 'გეგმით კუთხეში cdc.org.ge წარწერა აღარ ჩანს'],
      en: ['Link QR codes are free for every account', `Monthly plan: up to ${QR_PLAN_DAILY_LIMIT} lifetime codes per day, with photo, document, video and PDF`, 'Annual plan: same limit at a lower yearly price', 'A plan removes the cdc.org.ge corner label'],
    },
  },
};

function toolFacts(slug: string, label: string, entry?: CatalogEntry): TutorialItemFacts {
  const builtIn = BUILT_IN_TOOLS[slug];
  const en = clean(entry?.titleEn) || clean(entry?.adminLabel) || label;
  const ka = clean(entry?.titleKa) || en;
  return {
    key: `tool:${slug}`,
    kind: 'tool',
    title: { ka, en },
    description: {
      ka: clean(entry?.descriptionKa) || clean(entry?.subtitleKa),
      en: clean(entry?.descriptionEn) || clean(entry?.subtitleEn),
    },
    features: builtIn ? builtIn.features : { ka: cleanList(entry?.featuresKa), en: cleanList(entry?.featuresEn) },
    pricing: builtIn ? builtIn.pricing : { ka: clean(entry?.pricingLabelKa, 120), en: clean(entry?.pricingLabelEn, 120) },
  };
}

/** Product price shown in lari, e.g. "12.50 ₾" (the column is in tetri). */
function lari(minor: number): string {
  return minor <= 0 ? '' : `${(minor / 100).toFixed(minor % 100 === 0 ? 0 : 2)} ₾`;
}

export async function listTutorialItems(query: string): Promise<TutorialItemSummary[]> {
  const q = query.trim().toLowerCase().slice(0, 80);
  const catalog = await catalogEntries();
  const bySlug = new Map(catalog.map((e) => [e.slug as string, e]));
  const slugs = new Map<string, string>(DIGITAL_TOOLS.map((t) => [t.key, t.label]));
  for (const [slug, tool] of Object.entries(BUILT_IN_TOOLS)) if (!slugs.has(slug)) slugs.set(slug, tool.label);
  for (const e of catalog) if (!slugs.has(e.slug as string)) slugs.set(e.slug as string, clean(e.adminLabel) || (e.slug as string));

  const tools = [...slugs].map(([slug, label]) => {
    const facts = toolFacts(slug, label, bySlug.get(slug));
    return { key: facts.key, kind: 'tool' as const, title: facts.title.en, subtitle: facts.title.ka !== facts.title.en ? facts.title.ka : '' };
  });

  const products = await prisma.digitalProduct.findMany({
    where: {
      status: { not: 'ARCHIVED' },
      ...(q ? { OR: [{ title: { contains: q, mode: 'insensitive' } }, { titleEn: { contains: q, mode: 'insensitive' } }] } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 60,
    select: { id: true, title: true, titleEn: true, category: true },
  });

  const matches = (s: { title: string; subtitle: string }) => !q || `${s.title} ${s.subtitle}`.toLowerCase().includes(q);
  const custom = (await listCustomItems()).map((c) => ({ key: customKey(c.id), kind: 'custom' as const, title: c.title.en || c.title.ka, subtitle: c.title.en ? c.title.ka : '' }));
  return [
    ...custom.filter(matches),
    ...tools.filter(matches),
    ...products.map((p) => ({ key: `product:${p.id}`, kind: 'product' as const, title: p.titleEn || p.title, subtitle: p.titleEn ? p.title : p.category })),
  ];
}

/** The facts for one item key ("tool:<slug>", "product:<id>" or "custom:<id>"), or null when it does not exist. */
export async function getTutorialItem(key: string): Promise<TutorialItemFacts | null> {
  const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
  if (!id) return null;
  if (kind === 'tool') {
    const catalog = await catalogEntries();
    const entry = catalog.find((e) => e.slug === id);
    const label = DIGITAL_TOOLS.find((t) => t.key === id)?.label ?? BUILT_IN_TOOLS[id]?.label ?? clean(entry?.adminLabel);
    return label || entry ? toolFacts(id, label || id, entry) : null;
  }
  if (kind === 'custom') {
    const c = await getCustomItem(id);
    return c ? { key: customKey(c.id), kind: 'custom', title: c.title, description: c.description, features: { ka: [], en: [] }, pricing: { ka: '', en: '' } } : null;
  }
  if (kind !== 'product') return null;
  const p = await prisma.digitalProduct.findUnique({
    where: { id },
    select: { id: true, title: true, titleEn: true, description: true, descriptionEn: true, price: true, discountedPrice: true, category: true, howItWorksSteps: true },
  });
  if (!p) return null;
  const steps = Array.isArray(p.howItWorksSteps)
    ? (p.howItWorksSteps as unknown[]).map((s) => (typeof s === 'string' ? s : clean((s as { title?: string; text?: string })?.title ?? (s as { text?: string })?.text, 200))).map((s) => clean(s, 200)).filter(Boolean).slice(0, 6)
    : [];
  const price = lari(p.discountedPrice && p.discountedPrice < p.price ? p.discountedPrice : p.price);
  return {
    key: `product:${p.id}`,
    kind: 'product',
    title: { ka: clean(p.title, 160), en: clean(p.titleEn, 160) || clean(p.title, 160) },
    description: { ka: clean(p.description), en: clean(p.descriptionEn) || clean(p.description) },
    features: { ka: steps, en: steps },
    pricing: { ka: price || 'უფასო', en: price || 'Free' },
  };
}
