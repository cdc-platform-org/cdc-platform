// Rules of the tutorial video language switch as pure functions (no React, no network), so they can be tested on their own: where the new
// video starts, and which language the viewer picked last. Used by InteractiveVideoPlayer.tsx and useTutorialVideo.ts.

/** Where the old video was when its file was swapped. `share` (0..1) is set for a narrator voice switch, null for a language switch. */
export interface ResumePoint { seconds: number; share: number | null; wasPlaying: boolean }

/** Never land on the very last frame: a shorter translation would end the moment it is resumed. */
const END_MARGIN_SEC = 0.5;

/** The second the new video continues at: the same second for another language, the same share for another voice of the same video. */
export function resumeSeconds(point: Pick<ResumePoint, 'seconds' | 'share'>, duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const target = point.share === null ? point.seconds : duration * point.share;
  return Math.max(0, Math.min(target, duration - END_MARGIN_SEC));
}

const PREF_KEY = 'cdc-tutorial-video-language';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * The remembered choice counts only under the site language it was made in: someone who reads the site in Georgian but watches in English
 * keeps English, and after switching the site to Turkish gets Turkish videos. Private mode / blocked storage simply means "nothing remembered".
 */
export function readPreferredLanguage(siteLanguage: string, store: () => Store = () => window.localStorage): string | null {
  try {
    const saved = JSON.parse(store().getItem(PREF_KEY) ?? 'null') as { lang?: unknown; site?: unknown } | null;
    return saved && saved.site === siteLanguage && typeof saved.lang === 'string' && /^[a-z]{2}$/.test(saved.lang) ? saved.lang : null;
  } catch {
    return null;
  }
}

export function savePreferredLanguage(lang: string, siteLanguage: string, store: () => Store = () => window.localStorage): void {
  try {
    store().setItem(PREF_KEY, JSON.stringify({ lang, site: siteLanguage }));
  } catch {
    // Not remembered; the switch itself still works.
  }
}

/** The API answers with English when a video lacks the remembered language; the viewer's site language is the better second choice. */
export function betterLanguage(video: { language: string; availableLanguages: string[] }, wanted: string, siteLanguage: string): string | null {
  return video.language !== wanted && video.language !== siteLanguage && video.availableLanguages.includes(siteLanguage) ? siteLanguage : null;
}
