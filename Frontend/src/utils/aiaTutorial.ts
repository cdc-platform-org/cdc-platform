// The "How to use AIA" video tutorial: its link is NEXT_PUBLIC_AIA_TUTORIAL_VIDEO_URL (a YouTube, Vimeo, Bunny or .mp4
// https link, like every other tutorial video of the site; read at build time, so a Vercel redeploy follows a change).
// Returns null when it is not set or not a link the shared VideoEmbed can play; the dialog then shows the written steps only.
import { parseVideoUrl } from '../components/shared/VideoEmbed';

export function aiaTutorialVideoUrl(): string | null {
  const value = process.env.NEXT_PUBLIC_AIA_TUTORIAL_VIDEO_URL?.trim();
  return value && value.startsWith('https://') && parseVideoUrl(value) ? value : null;
}
