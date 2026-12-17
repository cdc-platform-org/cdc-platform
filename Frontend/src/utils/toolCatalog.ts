import type { ToolCatalogEntry, ToolCatalogStatus } from '../types/siteContent';
import { englishMentorName } from './englishMentor';

// Shared by /tools, /marketplace, and any future page that renders one of
// the admin-editable SaaS tool cards (see pages/admin/tools.tsx) — a field
// only overrides the page's own static/i18n default when it's actually
// been set to a non-empty value, so an admin can edit just e.g. the badge
// without having to also fill in every other field.
export function findToolEntry(tools: ToolCatalogEntry[] | undefined, slug: string): ToolCatalogEntry | undefined {
  const entry = tools?.find((t) => t.slug === slug);
  if (!entry || slug !== 'english-tutor') return entry;
  return { ...entry, titleKa: englishMentorName('ka', entry.titleKa), titleEn: englishMentorName('en', entry.titleEn) };
}

export function overrideText(fallback: string, override?: string): string {
  return override && override.trim() ? override : fallback;
}

export function overrideList(fallback: string[], override?: string[]): string[] {
  return override && override.length > 0 ? override : fallback;
}

// Slugs that already have their own hand-built card on /tools or
// /marketplace. Any other ACTIVE / COMING_SOON entry an admin adds in
// pages/admin/tools.tsx is rendered by /tools as a generic CMS card.
export const BUILT_IN_TOOL_SLUGS = [
  'childrens-book',
  'media-studio',
  'educator-hub',
  'proctoring',
  'english-tutor',
  'smart-reader',
  'enterprise-ai',
  'exam-screening',
  'cyber-sentinel',
  'ag-saia',
  // Store cards with their own catalog row (cardCatalogEntry below): never a generic /tools card as well.
  'ai-agents',
  'chatbot-builder',
];

// Card slug -> catalog slug where a page's card key differs from the CMS slug.
const CARD_KEY_TO_SLUG: Record<string, string> = { exam: 'exam-screening' };

// Cards that used to take everything from the shared "enterprise-ai" entry. Each now has its own row (so one of them can be hidden
// alone); an empty field of that row still falls back to the shared entry. Keep in step with Backend services/marketplace/toolCatalogStatus.ts.
export const SHARED_CARD_PARENT: Record<string, string> = { 'ai-agents': 'enterprise-ai', 'chatbot-builder': 'enterprise-ai' };
// Stricter status wins when a card has both its own row and the shared one: hiding the shared entry still hides both cards.
const STATUS_RANK: Record<ToolCatalogStatus, number> = { ACTIVE: 0, COMING_SOON: 1, ADMIN_ONLY: 2, DISABLED: 3 };
// Own keys only: a hand-written status such as "toString" must not read an inherited Object member; an unknown status ranks as ACTIVE.
const rank = (s: string) => (Object.prototype.hasOwnProperty.call(STATUS_RANK, s) ? STATUS_RANK[s as ToolCatalogStatus] : 0);
export const stricterStatus = (a: ToolCatalogStatus, b: ToolCatalogStatus): ToolCatalogStatus => (rank(a) >= rank(b) ? a : b);

const isFilled = (v: unknown) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);

/** The catalog entry a store card reads: its own row, filled in from the shared row where it has one (see SHARED_CARD_PARENT). */
export function cardCatalogEntry(tools: ToolCatalogEntry[] | undefined, cardKey: string): ToolCatalogEntry | undefined {
  const own = findToolEntry(tools, CARD_KEY_TO_SLUG[cardKey] ?? cardKey);
  const parentSlug = SHARED_CARD_PARENT[cardKey];
  const parent = parentSlug ? findToolEntry(tools, parentSlug) : undefined;
  if (!parent || !own) return own ?? parent;
  const merged: ToolCatalogEntry = { ...parent };
  for (const [key, value] of Object.entries(own) as [keyof ToolCatalogEntry, unknown][]) {
    if (isFilled(value)) (merged as unknown as Record<string, unknown>)[key] = value;
  }
  // A cover is one unit: an own KA picture must not be paired with the shared row's EN picture (resolveToolCoverUrl falls back
  // from EN to the same row's KA). The store order is the card's own, never inherited.
  const ownCover = isFilled(own.imageUrl) || isFilled(own.imageUrlEn);
  return {
    ...merged,
    ...(ownCover ? { imageUrl: own.imageUrl, imageUrlEn: own.imageUrlEn } : {}),
    sortOrder: own.sortOrder,
    slug: own.slug,
    status: stricterStatus(own.status, parent.status),
  };
}

// True when a tool set to "Admin only" must be hidden from this viewer.
export function isHiddenAdminOnly(tools: ToolCatalogEntry[] | undefined, cardKey: string, viewerIsAdmin: boolean): boolean {
  if (viewerIsAdmin) return false;
  return cardCatalogEntry(tools, cardKey)?.status === 'ADMIN_ONLY';
}

export function customToolEntries(tools: ToolCatalogEntry[] | undefined, viewerIsAdmin = false): ToolCatalogEntry[] {
  return (tools ?? []).filter(
    (t) =>
      t.status !== 'DISABLED' &&
      (viewerIsAdmin || t.status !== 'ADMIN_ONLY') &&
      !BUILT_IN_TOOL_SLUGS.includes(t.slug.trim()) &&
      Boolean((t.titleKa ?? '').trim() || (t.titleEn ?? '').trim()),
  );
}

export function resolveToolCoverUrl(
  entry: Pick<ToolCatalogEntry, 'imageUrl' | 'imageUrlEn'> | undefined,
  lang: string
): string | undefined {
  if (!entry) return undefined;
  const ka = entry.imageUrl?.trim() || undefined;
  const en = entry.imageUrlEn?.trim() || undefined;
  return lang === 'ka' ? (ka ?? en) : (en ?? ka);
}
