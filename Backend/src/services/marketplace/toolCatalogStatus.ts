/**
 * The admin Tool Catalog status (SiteContent "tool-catalog", edited at Frontend pages/admin/tools.tsx) that decides whether an
 * AI tool can be bought. The "ai-agents" and "chatbot-builder" store cards have their own rows but used to share
 * "enterprise-ai": the stricter of the two statuses wins, so hiding "enterprise-ai" still hides both and one card can be hidden
 * alone. Keep in step with Frontend src/utils/toolCatalog.ts (SHARED_CARD_PARENT, cardCatalogEntry).
 * Every way to start a trial of or pay for such a tool goes through isToolOnSaleFor (checkout, trials, the Business AI agent
 * checkout, the AI Agent Suite billing trial), so "Hidden" really means "not for sale"; access already paid for is never cut.
 */
import { prisma } from '../../lib/prisma';

export type ToolCatalogStatus = 'ACTIVE' | 'COMING_SOON' | 'DISABLED' | 'ADMIN_ONLY';

const SHARED_CARD_PARENT: Record<string, string> = { 'ai-agents': 'enterprise-ai', 'chatbot-builder': 'enterprise-ai' };
const STATUS_RANK: Record<ToolCatalogStatus, number> = { ACTIVE: 0, COMING_SOON: 1, ADMIN_ONLY: 2, DISABLED: 3 };
const isStatus = (v: unknown): v is ToolCatalogStatus => typeof v === 'string' && Object.prototype.hasOwnProperty.call(STATUS_RANK, v);

/** The effective status of a tool key in the catalog content; null when no row names it (the tool's built-in default applies). */
export function toolCatalogStatus(content: unknown, key: string): ToolCatalogStatus | null {
  const tools = (content as { tools?: unknown } | null)?.tools;
  if (!Array.isArray(tools)) return null;
  const statusOf = (slug: string): ToolCatalogStatus | null => {
    const row = tools.find((t): t is { slug?: unknown; status?: unknown } => !!t && typeof t === 'object' && (t as { slug?: unknown }).slug === slug);
    return row && isStatus(row.status) ? row.status : null;
  };
  const parent = Object.prototype.hasOwnProperty.call(SHARED_CARD_PARENT, key) ? SHARED_CARD_PARENT[key] : null;
  const statuses = [statusOf(key), parent ? statusOf(parent) : null].filter((s): s is ToolCatalogStatus => s !== null);
  if (!statuses.length) return null;
  return statuses.reduce((a, b) => (STATUS_RANK[a] >= STATUS_RANK[b] ? a : b));
}

/** Whether a new purchase (or renewal) is allowed: hidden, coming-soon and, for non-admins, draft tools cannot be bought. */
export function isPurchasable(status: ToolCatalogStatus | null, isAdmin: boolean): boolean {
  return !(status === 'DISABLED' || status === 'COMING_SOON' || (status === 'ADMIN_ONLY' && !isAdmin));
}

export const TOOL_NOT_ON_SALE = { code: 'TOOL_NOT_AVAILABLE', message: 'This tool is not available for purchase.' } as const;

/** Whether this user may start a trial of or buy the tool now; the admin role is read only for a draft (admin-only) tool. */
export async function isToolOnSaleFor(key: string, userId: string): Promise<boolean> {
  const row = await prisma.siteContent.findUnique({ where: { page: 'tool-catalog' }, select: { content: true } });
  const status = toolCatalogStatus(row?.content ?? null, key);
  if (status !== 'ADMIN_ONLY') return isPurchasable(status, false);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { adminRole: true } });
  return isPurchasable(status, !!user?.adminRole);
}
