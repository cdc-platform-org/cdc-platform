/**
 * Landing-page showcase photos of an ecosystem tool (dxf.cdc.org.ge shows them above the fold of its examples).
 * Exports: listShowcase, addShowcaseItem, replaceShowcaseImage, updateShowcaseItem, deleteShowcaseItem,
 * reorderShowcase, SHOWCASE_LIMITS, ShowcaseItem.
 *
 * Stored as an ordered JSON array on tool_access_configs.showcaseImages (array order = display order), so no new
 * table. The image bytes live in the shared managed image store (services/integrations/imageStorage.ts: Bunny,
 * local fallback); this file only keeps the URLs. Routes: routes/admin/adminToolAccess.ts (write, admin only) and
 * routes/toolAccess.ts (public read). Old image files are removed by the route AFTER the DB write succeeded.
 */
import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { ecosystemTool } from '../../config/ecosystemTools';
import { ToolAccessError } from './toolAccessService';

export const SHOWCASE_LIMITS = { maxItems: 12, maxTitle: 80, maxDescription: 240, maxUploadBytes: 8 * 1024 * 1024 } as const;
export const SHOWCASE_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface ShowcaseItem { id: string; imageUrl: string; title: string; description: string }

function toolOrThrow(toolKey: string) {
  const tool = ecosystemTool(toolKey);
  if (!tool) throw new ToolAccessError('UNKNOWN_TOOL', 'Unknown ecosystem tool.', 404);
  return tool;
}

/** Defensive parse: a hand-edited or malformed JSON value never breaks the public landing. */
function parseItems(value: Prisma.JsonValue | null | undefined): ShowcaseItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const v = raw as Record<string, unknown> | null;
    if (!v || typeof v.id !== 'string' || typeof v.imageUrl !== 'string') return [];
    return [{ id: v.id, imageUrl: v.imageUrl, title: typeof v.title === 'string' ? v.title : '', description: typeof v.description === 'string' ? v.description : '' }];
  });
}

export async function listShowcase(toolKey: string): Promise<ShowcaseItem[]> {
  toolOrThrow(toolKey);
  const row = await prisma.toolAccessConfig.findUnique({ where: { toolKey }, select: { showcaseImages: true } });
  return parseItems(row?.showcaseImages);
}

async function save(adminId: string, toolKey: string, items: ShowcaseItem[]): Promise<ShowcaseItem[]> {
  const tool = toolOrThrow(toolKey);
  const showcaseImages = items as unknown as Prisma.InputJsonValue;
  // A tool without a saved config row gets one with its registry defaults, so trial settings do not change.
  await prisma.toolAccessConfig.upsert({
    where: { toolKey },
    update: { showcaseImages, updatedByAdminId: adminId },
    create: { toolKey, ...tool.defaults, showcaseImages, updatedByAdminId: adminId },
  });
  return items;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export async function addShowcaseItem(adminId: string, toolKey: string, input: { imageUrl: string; title?: unknown; description?: unknown }): Promise<{ item: ShowcaseItem; items: ShowcaseItem[] }> {
  const items = await listShowcase(toolKey);
  if (items.length >= SHOWCASE_LIMITS.maxItems) throw new ToolAccessError('SHOWCASE_FULL', `At most ${SHOWCASE_LIMITS.maxItems} showcase photos.`, 400);
  const item: ShowcaseItem = { id: randomUUID(), imageUrl: input.imageUrl, title: cleanText(input.title, SHOWCASE_LIMITS.maxTitle), description: cleanText(input.description, SHOWCASE_LIMITS.maxDescription) };
  return { item, items: await save(adminId, toolKey, [...items, item]) };
}

function indexOrThrow(items: ShowcaseItem[], id: string): number {
  const index = items.findIndex((i) => i.id === id);
  if (index < 0) throw new ToolAccessError('SHOWCASE_NOT_FOUND', 'Showcase photo not found.', 404);
  return index;
}

/** Returns the previous image URL so the route can delete that file once the new one is saved. */
export async function replaceShowcaseImage(adminId: string, toolKey: string, id: string, imageUrl: string): Promise<{ previousUrl: string; items: ShowcaseItem[] }> {
  const items = await listShowcase(toolKey);
  const index = indexOrThrow(items, id);
  const previousUrl = items[index].imageUrl;
  items[index] = { ...items[index], imageUrl };
  return { previousUrl, items: await save(adminId, toolKey, items) };
}

export async function updateShowcaseItem(adminId: string, toolKey: string, id: string, input: { title?: string; description?: string }): Promise<ShowcaseItem[]> {
  const items = await listShowcase(toolKey);
  const index = indexOrThrow(items, id);
  items[index] = {
    ...items[index],
    ...(input.title !== undefined ? { title: cleanText(input.title, SHOWCASE_LIMITS.maxTitle) } : {}),
    ...(input.description !== undefined ? { description: cleanText(input.description, SHOWCASE_LIMITS.maxDescription) } : {}),
  };
  return save(adminId, toolKey, items);
}

export async function deleteShowcaseItem(adminId: string, toolKey: string, id: string): Promise<{ removed: ShowcaseItem; items: ShowcaseItem[] }> {
  const items = await listShowcase(toolKey);
  const index = indexOrThrow(items, id);
  const [removed] = items.splice(index, 1);
  return { removed, items: await save(adminId, toolKey, items) };
}

/** `ids` must be exactly the current ids in the new order (no adds or drops through this call). */
export async function reorderShowcase(adminId: string, toolKey: string, ids: string[]): Promise<ShowcaseItem[]> {
  const items = await listShowcase(toolKey);
  const byId = new Map(items.map((i) => [i.id, i]));
  if (ids.length !== items.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
    throw new ToolAccessError('SHOWCASE_ORDER_MISMATCH', 'The new order must list every showcase photo exactly once.', 400);
  }
  return save(adminId, toolKey, ids.map((id) => byId.get(id)!));
}
