// The site-wide background music of video walkthroughs: one track the admin uploads once (/admin/tutorials), played by the
// public player under every tutorial that has no music of its own: slide renders and screen recordings from
// scripts/tutorial-agent alike. It is never baked into the MP4, so viewers can mute it and the admin can swap it without
// re-rendering. Stored in SiteContent (page below); the admin routes are in routes/admin/adminVideoTutorials.ts, the
// public read in routes/videoTutorialsPublic.ts.
import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';

const PAGE = 'video-tutorials-settings';
/** Under a voice the track should sit far back: 12% of a mastered song is clearly audible, never over the narration. */
export const DEFAULT_MUSIC_VOLUME = 0.12;

export interface DefaultMusic { url: string; volume: number; name: string; enabled: boolean }
export type PlayerMusic = { url: string; volume: number };

/** The stored JSON is checked field by field: only an https URL reaches the player's <audio>, the volume stays in 0..1. */
export function readDefaultMusicSetting(content: unknown): DefaultMusic | null {
  const raw = (content as { defaultMusic?: Record<string, unknown> } | null)?.defaultMusic;
  if (!raw || typeof raw !== 'object' || typeof raw.url !== 'string' || !/^https:\/\/[^\s]+$/.test(raw.url)) return null;
  const volume = typeof raw.volume === 'number' && Number.isFinite(raw.volume) ? Math.min(1, Math.max(0, raw.volume)) : DEFAULT_MUSIC_VOLUME;
  const name = (typeof raw.name === 'string' ? raw.name : 'music').slice(0, 120);
  return { url: raw.url, volume, name, enabled: raw.enabled !== false };
}

/** What the player plays: the tutorial's own music, else the site music when it is switched on, else nothing. */
export function musicFor(result: { music?: PlayerMusic } | undefined, site: DefaultMusic | null): PlayerMusic | null {
  if (result?.music) return result.music;
  return site?.enabled ? { url: site.url, volume: site.volume } : null;
}

export async function getDefaultMusic(): Promise<DefaultMusic | null> {
  const row = await prisma.siteContent.findUnique({ where: { page: PAGE }, select: { content: true } });
  return readDefaultMusicSetting(row?.content ?? null);
}

/** Saves the whole setting; other keys of the settings page are kept. */
export async function saveDefaultMusic(music: DefaultMusic): Promise<void> {
  const row = await prisma.siteContent.findUnique({ where: { page: PAGE }, select: { content: true } });
  const previous = row?.content && typeof row.content === 'object' && !Array.isArray(row.content) ? (row.content as Record<string, unknown>) : {};
  const content = { ...previous, defaultMusic: music } as unknown as Prisma.InputJsonValue;
  await prisma.siteContent.upsert({ where: { page: PAGE }, update: { content }, create: { page: PAGE, content } });
}
