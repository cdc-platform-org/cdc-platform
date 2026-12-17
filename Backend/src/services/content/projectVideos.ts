/**
 * Videos of a showcase project (Project.videos): edited in the admin project editor (Frontend pages/admin/projects/edit/[id].tsx),
 * shown in the public /projects modal (Frontend shared/VideoEmbed.tsx). A video is either
 *   - a player link: YouTube, Vimeo, or our own Bunny Stream library, or
 *   - a file this server stored through POST /api/admin/media/video (routes/admin/adminMediaUploads.ts, folder admin-media).
 * A file on any other host is refused, so the public showcase never streams from an arbitrary server.
 * The column is free-form JSON: writes go through projectVideosSchema, reads through readProjectVideos (shape check only).
 */
import { z } from 'zod';
import { BACKEND_URL, BUNNY_CDN_URL } from '../../utils/env';
import { signEmbedUrl } from '../integrations/bunnySignedEmbed';

/** Most videos one project shows. */
export const PROJECT_MAX_VIDEOS = 10;
const MEDIA_FOLDER = 'admin-media';
const URL_MAX = 500;

export type ProjectVideoKind = 'youtube' | 'vimeo' | 'bunny' | 'file';
export interface ProjectVideo {
  url: string;
  title?: string;
}

/** True for a video file stored by /api/admin/media/video (`video-<time>-<uuid>.<ext>` under admin-media/). */
export function isStoredProjectVideoFile(value: string): boolean {
  const prefixes = [`${BACKEND_URL}/uploads/${MEDIA_FOLDER}/`];
  if (BUNNY_CDN_URL) prefixes.push(`${BUNNY_CDN_URL.replace(/\/$/, '')}/${MEDIA_FOLDER}/`);
  return prefixes.some((p) => value.startsWith(p) && /^video-[\w-]+\.(mp4|webm|mov)$/i.test(value.slice(p.length)));
}

/**
 * Which player shows this link, with the same URL shapes Frontend parseVideoUrl (shared/VideoEmbed.tsx) accepts, so a saved
 * link never turns into an empty spot on the public page. null = not a video this site can play.
 */
export function projectVideoKind(value: string): ProjectVideoKind | null {
  if (value.length > URL_MAX) return null;
  if (isStoredProjectVideoFile(value)) return 'file';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtu.be') return /^\/[\w-]{11}$/.test(url.pathname) ? 'youtube' : null;
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') return /^[\w-]{11}$/.test(url.searchParams.get('v') ?? '') ? 'youtube' : null;
    return /^\/(embed|shorts|live)\/[\w-]{11}\/?$/.test(url.pathname) ? 'youtube' : null;
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') return /^\/(?:video\/)?\d+(?:\/[\da-f]+)?\/?$/i.test(url.pathname) ? 'vimeo' : null;
  if (host === 'iframe.mediadelivery.net' || host === 'player.mediadelivery.net') {
    return /^\/(?:embed|play)\/\d+\/[\da-f-]{36}\/?$/i.test(url.pathname) ? 'bunny' : null;
  }
  return null;
}

/** A Bunny player link is stored without a signature: responses sign it again (bunnySignedEmbed.ts), a stored token only expires. */
function unsigned(value: string): string {
  if (projectVideoKind(value) !== 'bunny') return value;
  const url = new URL(value);
  url.searchParams.delete('token');
  url.searchParams.delete('expires');
  return url.toString();
}

export const projectVideoSchema = z.object({
  url: z
    .string()
    .trim()
    .max(URL_MAX)
    .refine((v) => projectVideoKind(v) !== null, 'Use a YouTube, Vimeo or Bunny Stream link, or upload the video file.')
    .transform(unsigned),
  title: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => v || undefined),
});

export const projectVideosSchema = z.array(projectVideoSchema).max(PROJECT_MAX_VIDEOS, `At most ${PROJECT_MAX_VIDEOS} videos per project.`);

/** The stored list, keeping only well-formed entries (a hand-edited row must not break the page). */
export function readProjectVideos(raw: unknown): ProjectVideo[] {
  if (!Array.isArray(raw)) return [];
  const videos: ProjectVideo[] = [];
  for (const item of raw.slice(0, PROJECT_MAX_VIDEOS)) {
    if (!item || typeof item !== 'object') continue;
    const { url, title } = item as { url?: unknown; title?: unknown };
    if (typeof url !== 'string' || !projectVideoKind(url)) continue;
    videos.push({ url, ...(typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 200) } : {}) });
  }
  return videos;
}

/** For public responses: Bunny player links get a short-lived signature (the stored list stays plain). */
export function publicProjectVideos(raw: unknown): ProjectVideo[] {
  return readProjectVideos(raw).map((v) => ({ ...v, url: signEmbedUrl(v.url) }));
}
