// Zod schemas for the admin side of the universal ecosystem tool access (routes/admin/adminToolAccess.ts).
// Limits come from config/ecosystemTools.ts so the API, the service and the admin form agree.
import { z } from 'zod';
import { TOOL_ACCESS_LIMITS } from '../config/ecosystemTools';

const VIDEO_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com', 'vimeo.com', 'player.vimeo.com', 'iframe.mediadelivery.net', 'player.mediadelivery.net']);

/** https only; a host the site's player embeds (Frontend shared/VideoEmbed.tsx) or a direct .mp4 file. */
export function isTutorialVideoUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password) return false;
  const host = url.hostname.replace(/^www\./, '');
  return VIDEO_HOSTS.has(host) || /\.mp4$/i.test(url.pathname);
}

// Exactly one of: +N days, an end date, or unlimited.
export const extendToolAccessSchema = z.union([
  z.object({ days: z.number().int().min(TOOL_ACCESS_LIMITS.minDays).max(TOOL_ACCESS_LIMITS.maxDays) }).strict(),
  z.object({ until: z.string().datetime({ offset: true }) }).strict(),
  z.object({ unlimited: z.literal(true) }).strict(),
]);

export const toolAccessConfigSchema = z.object({
  autoTrialEnabled: z.boolean(),
  defaultTrialDays: z.number().int().min(TOOL_ACCESS_LIMITS.minDays).max(TOOL_ACCESS_LIMITS.maxTrialDays),
  trialCredits: z.number().int().min(0).max(TOOL_ACCESS_LIMITS.maxTrialCredits),
  tutorialVideoUrl: z.union([z.literal(''), z.null(), z.string().trim().max(500).refine(isTutorialVideoUrl, 'Use an https YouTube, Vimeo, Bunny Stream or .mp4 link.')]).optional(),
}).strict();

export const testCreditsSchema = z.object({
  credits: z.number().int().min(1).max(TOOL_ACCESS_LIMITS.maxTestCredits),
  toolKey: z.string().max(60).nullable().optional(),
}).strict();

// Landing showcase photos (routes/admin/adminToolAccess.ts). The image itself comes as multipart `image`.
export const showcaseTextSchema = z.object({
  title: z.string().trim().max(80).optional(),
  description: z.string().trim().max(240).optional(),
}).strict();

export const showcaseOrderSchema = z.object({ ids: z.array(z.string().uuid()).max(12) }).strict();
