/**
 * Custom walkthroughs: guides that are not an AI tool or a store product ("How to register as a business", ...). The admin writes a
 * title and a short description (ka + en) at /admin/tutorials; the key is "custom:<id>" and the rest of the pipeline (draft, render, public
 * player, /tutorials list) treats it like any other item. Stored in SiteContent page "video-tutorials-custom" (JSON, no migration).
 */
import crypto from 'crypto';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

const PAGE = 'video-tutorials-custom';
export interface CustomItem { id: string; title: { ka: string; en: string }; description: { ka: string; en: string }; createdAt: string }
type Store = Record<string, CustomItem>;

export const CUSTOM_ID = /^[a-f0-9]{10}$/;
export const customKey = (id: string) => `custom:${id}`;

async function read(): Promise<Store> {
  const row = await prisma.siteContent.findUnique({ where: { page: PAGE }, select: { content: true } });
  const items = (row?.content as { items?: Store } | null)?.items;
  return items && typeof items === 'object' ? items : {};
}

async function write(items: Store): Promise<void> {
  const content = { items } as unknown as Prisma.InputJsonValue;
  await prisma.siteContent.upsert({ where: { page: PAGE }, update: { content }, create: { page: PAGE, content } });
}

export const listCustomItems = async (): Promise<CustomItem[]> => Object.values(await read()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
export const getCustomItem = async (id: string): Promise<CustomItem | null> => (CUSTOM_ID.test(id) ? (await read())[id] ?? null : null);

export type CustomInput = Pick<CustomItem, 'title' | 'description'>;

export async function saveCustomItem(input: CustomInput, id?: string): Promise<CustomItem | null> {
  const items = await read();
  if (id && !items[id]) return null;
  const itemId = id ?? crypto.randomBytes(5).toString('hex');
  items[itemId] = { id: itemId, ...input, createdAt: items[itemId]?.createdAt ?? new Date().toISOString() };
  await write(items);
  return items[itemId];
}

export async function deleteCustomItem(id: string): Promise<boolean> {
  const items = await read();
  if (!items[id]) return false;
  delete items[id];
  await write(items);
  return true;
}
