// Deterministic date/time formatting for SSR pages.
// `toLocaleString()` with no arguments uses the runtime's own locale and time
// zone, so the server (UTC, en-US) and a Tbilisi browser render different
// strings and React throws hydration errors (#418/#423/#425). Pinning both the
// locale and the zone makes server and client output identical. Platform
// times are announced in Tbilisi time, so that is the zone we pin.

export const PLATFORM_TIME_ZONE = 'Asia/Tbilisi';

const DATE_LOCALES: Record<string, string> = {
  ka: 'ka-GE',
  en: 'en-GB',
  de: 'de-DE',
  es: 'es-ES',
  fr: 'fr-FR',
  uk: 'uk-UA',
  tr: 'tr-TR',
  hy: 'hy-AM',
  az: 'az-AZ',
};

/** BCP-47 tag for a site locale (falls back to en-GB). */
export function dateLocaleFor(lang: string | undefined): string {
  return (lang && DATE_LOCALES[lang]) || 'en-GB';
}

/** e.g. "24 Nov 2026, 19:00", always in Tbilisi time. Empty string for an invalid date. */
export function formatPlatformDateTime(value: string | number | Date, lang: string | undefined): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(dateLocaleFor(lang), {
    timeZone: PLATFORM_TIME_ZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}
