// Admin-panel strings for the 7 non-KA/EN site locales (de, es, fr, uk, tr,
// hy, az), keyed by the English source text passed to at() — same gettext
// style as ../ka/. Added per area; any string missing here shows in English.
// Currently covered: the Traffic analytics tab (./traffic.ts).
import type { AdminLang } from '../runtime';
import { TRAFFIC } from './traffic';

type Dict = Record<string, string>;

export const OTHER_LOCALES: Partial<Record<AdminLang, Dict>> = {
  de: TRAFFIC.de,
  es: TRAFFIC.es,
  fr: TRAFFIC.fr,
  uk: TRAFFIC.uk,
  tr: TRAFFIC.tr,
  hy: TRAFFIC.hy,
  az: TRAFFIC.az,
};

// Native names for the language picker in AdminLayout.
export const ADMIN_LANG_NAMES: Record<AdminLang, string> = {
  ka: 'ქართული', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français',
  uk: 'Українська', tr: 'Türkçe', hy: 'Հայերեն', az: 'Azərbaycanca',
};
