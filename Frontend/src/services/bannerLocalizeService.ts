/**
 * Client for POST /admin/translate-fields/banner: makes an English banner from a Georgian one (same look, English text).
 * Used by the tool-card cover field and the Aia banner editor. Nothing is saved here; the caller stores the returned URL.
 */
import apiClient from './apiClient';

export interface LocalizeBannerInput {
  sourceUrl?: string;
  titleKa?: string; titleEn?: string;
  descriptionKa?: string; descriptionEn?: string;
  badgeKa?: string; badgeEn?: string;
  /** The Georgian banner carries no text (nothing to translate). */
  noText?: boolean;
}
export interface LocalizeBannerResult { url: string; titleEn: string; descriptionEn: string; badgeEn: string }

export async function localizeBanner(input: LocalizeBannerInput): Promise<LocalizeBannerResult> {
  const res = await apiClient.post<{ data: LocalizeBannerResult }>('/admin/translate-fields/banner', input);
  return res.data.data;
}

/** The server's own message when it gave one, else the fallback. */
export function bannerErrorMessage(err: unknown, fallback: string): string {
  return (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback;
}
