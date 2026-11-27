/**
 * ONE place that decides which pre-recorded presentation video the public
 * site shows (compact block on the home page, full block on /about).
 *
 * To publish or replace the recording: put the files in Frontend/public/videos/
 * (poster in public/images/) and change the paths below, or point them at an
 * https CDN URL. Nothing else needs to change. While `sources` is empty the
 * block shows a tidy "coming soon" placeholder instead of a broken player.
 *
 * Why a plain recorded file and never a live avatar or LLM session: a public
 * visitor must cost 0 AI minutes. Live Simli/LLM sessions are metered per
 * signed-in user (Backend config/languageTeacher/limits.ts) and are not for
 * anonymous traffic. The player in src/components/cdcIntro/PresentationVideo.tsx
 * fetches no video bytes until the visitor presses play.
 */

export interface PresentationSource {
  src: string;
  type: 'video/mp4' | 'video/webm' | 'video/ogg';
}

export interface PresentationCaption {
  /** BCP-47 language of the subtitle track, e.g. 'ka'. */
  lang: string;
  /** Label shown in the player's subtitle menu, in that language. */
  label: string;
  /** WebVTT file. */
  src: string;
}

export interface PresentationVideoConfig {
  /** Best format first (e.g. webm then mp4). Empty = not uploaded yet. */
  sources: readonly PresentationSource[];
  /** Still image shown before play. null = a neutral gradient. */
  poster: string | null;
  captions: readonly PresentationCaption[];
}

export const PRESENTATION_VIDEO: PresentationVideoConfig = {
  // Example once the recording exists:
  //   sources: [
  //     { src: '/videos/cdc-presentation.webm', type: 'video/webm' },
  //     { src: '/videos/cdc-presentation.mp4', type: 'video/mp4' },
  //   ],
  //   poster: '/images/cdc-presentation-poster.jpg',
  //   captions: [{ lang: 'ka', label: 'ქართული', src: '/videos/cdc-presentation.ka.vtt' }],
  sources: [],
  poster: null,
  captions: [],
};

/**
 * A path on this site ("/videos/x.mp4") or an https URL. Anything else
 * (protocol-relative "//host", "javascript:", "data:", backslashes,
 * whitespace) is ignored, so a typo or a bad paste in the config above can
 * never turn into a script or a request to an unexpected scheme.
 */
export function isSafeMediaUrl(url: string): boolean {
  if (typeof url !== 'string' || url === '' || /[\s\\]/.test(url)) return false;
  return /^\/[^/]/.test(url) || /^https:\/\/[^/]+/i.test(url);
}

export interface PlayablePresentation {
  sources: PresentationSource[];
  poster: string | null;
  captions: PresentationCaption[];
}

/** The usable part of a config, or null when there is nothing to play yet. */
export function playablePresentation(config: PresentationVideoConfig = PRESENTATION_VIDEO): PlayablePresentation | null {
  const sources = config.sources.filter((s) => isSafeMediaUrl(s.src));
  if (sources.length === 0) return null;
  return {
    sources,
    poster: config.poster && isSafeMediaUrl(config.poster) ? config.poster : null,
    captions: config.captions.filter((c) => isSafeMediaUrl(c.src)),
  };
}
