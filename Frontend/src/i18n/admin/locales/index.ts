// Admin-panel strings for the 7 non-KA/EN site locales (de, es, fr, uk, tr,
// hy, az), keyed by the English source text passed to at() — same gettext
// style as ../ka/. Added per area; any string missing here shows in English.
// Currently covered: the Traffic analytics tab (./traffic.ts) and the marketing
// planner's "+ post" buttons (./plannerAdd.ts).
import type { AdminLang } from '../runtime';
import { TRAFFIC } from './traffic';
import { PLANNER_ADD } from './plannerAdd';

type Dict = Record<string, string>;

export const OTHER_LOCALES: Partial<Record<AdminLang, Dict>> = {
  de: { ...TRAFFIC.de, ...PLANNER_ADD.de },
  es: { ...TRAFFIC.es, ...PLANNER_ADD.es },
  fr: { ...TRAFFIC.fr, ...PLANNER_ADD.fr },
  uk: { ...TRAFFIC.uk, ...PLANNER_ADD.uk },
  tr: { ...TRAFFIC.tr, ...PLANNER_ADD.tr },
  hy: { ...TRAFFIC.hy, ...PLANNER_ADD.hy },
  az: { ...TRAFFIC.az, ...PLANNER_ADD.az },
};

// Native names for the language picker in AdminLayout.
export const ADMIN_LANG_NAMES: Record<AdminLang, string> = {
  ka: 'ქართული', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français',
  uk: 'Українська', tr: 'Türkçe', hy: 'Հայերեն', az: 'Azərbaycanca',
};
