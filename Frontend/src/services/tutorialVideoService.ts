// Public API client: the finished tutorial video of a tool or product in the visitor's language.
// Backend: Backend/src/routes/videoTutorialsPublic.ts. Player: components/videoTutorials/.
import apiClient from './apiClient';

export interface TutorialVideo {
  language: string;
  availableLanguages: string[];
  title: string;
  mp4Url: string;
  seconds: number;
  /** Background music played next to the video (not baked in); null when the tutorial has none. */
  music: { url: string; volume: number } | null;
}

/** Language names in their own language, for the video language switcher (same nine locales as the site). */
export const LANGUAGE_NATIVE_NAMES: Record<string, string> = {
  ka: 'ქართული', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français', uk: 'Українська', tr: 'Türkçe', hy: 'Հայերեն', az: 'Azərbaycanca',
};

/** Resolves to null when the item has no video (404) or the request fails: pages simply show nothing then. */
export async function fetchTutorialVideo(itemKey: string, lang: string): Promise<TutorialVideo | null> {
  try {
    const { data } = await apiClient.get<{ data: TutorialVideo }>(`/public/video-tutorials/${encodeURIComponent(itemKey)}`, { params: { lang }, silent401: true });
    return data.data;
  } catch {
    return null;
  }
}

export interface TutorialListEntry { key: string; title: string; coverUrl: string | null; seconds: number; languages: string[] }

/** Every walkthrough that has a rendered video (GET /public/video-tutorials), for the public /tutorials page. [] on any failure. */
export async function fetchTutorialList(lang: string): Promise<TutorialListEntry[]> {
  try {
    const { data } = await apiClient.get<{ data: TutorialListEntry[] }>('/public/video-tutorials', { params: { lang }, silent401: true });
    return data.data;
  } catch {
    return [];
  }
}
