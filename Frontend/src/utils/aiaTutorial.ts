// The "How to use AIA" video tutorial, in this order of preference:
//  1. The screen recording published at /admin/tutorials on the walkthrough "How to use AIA" (key below; made by
//     scripts/tutorial-agent, tools/aia.json). It plays in the site player with the in-player language switcher and appears as soon as it
//     is uploaded - no redeploy. NEXT_PUBLIC_AIA_TUTORIAL_ITEM overrides the key if the walkthrough is ever re-created.
//  2. NEXT_PUBLIC_AIA_TUTORIAL_VIDEO_URL (a YouTube, Vimeo, Bunny or .mp4 https link, read at build time).
//  3. Neither: the dialog shows "being prepared" and the written steps.
import { parseVideoUrl } from '../components/shared/VideoEmbed';

/** Walkthrough key of the AIA tutorial (custom item created at /admin/tutorials on 2026-12-17). */
export function aiaTutorialItemKey(): string {
  const value = process.env.NEXT_PUBLIC_AIA_TUTORIAL_ITEM?.trim();
  return value && /^(tool|product|custom):[A-Za-z0-9_.-]{1,100}$/.test(value) ? value : 'custom:ab1364d5cb';
}

export function aiaTutorialVideoUrl(): string | null {
  const value = process.env.NEXT_PUBLIC_AIA_TUTORIAL_VIDEO_URL?.trim();
  return value && value.startsWith('https://') && parseVideoUrl(value) ? value : null;
}
