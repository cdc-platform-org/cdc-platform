// Admin-panel strings for the 7 non-KA/EN site locales (de, es, fr, uk, tr,
// hy, az), keyed by the English source text passed to at() — same gettext
// style as ../ka/. Added per area; any string missing here shows in English.
// Currently covered: the Traffic analytics tab (./traffic.ts), the marketing
// planner's "+ post" buttons (./plannerAdd.ts), the curriculum editor's AI toolbar
// and lesson menus (./courseEditor.ts) and its Knowledge / RAG sources panel (./courseRagSources.ts).
import type { AdminLang } from '../runtime';
import { TRAFFIC } from './traffic';
import { PLANNER_ADD } from './plannerAdd';
import { COURSE_EDITOR } from './courseEditor';
import { COURSE_RAG_SOURCES } from './courseRagSources';

type Dict = Record<string, string>;

export const OTHER_LOCALES: Partial<Record<AdminLang, Dict>> = {
  de: { ...TRAFFIC.de, ...PLANNER_ADD.de, ...COURSE_EDITOR.de, ...COURSE_RAG_SOURCES.de },
  es: { ...TRAFFIC.es, ...PLANNER_ADD.es, ...COURSE_EDITOR.es, ...COURSE_RAG_SOURCES.es },
  fr: { ...TRAFFIC.fr, ...PLANNER_ADD.fr, ...COURSE_EDITOR.fr, ...COURSE_RAG_SOURCES.fr },
  uk: { ...TRAFFIC.uk, ...PLANNER_ADD.uk, ...COURSE_EDITOR.uk, ...COURSE_RAG_SOURCES.uk },
  tr: { ...TRAFFIC.tr, ...PLANNER_ADD.tr, ...COURSE_EDITOR.tr, ...COURSE_RAG_SOURCES.tr },
  hy: { ...TRAFFIC.hy, ...PLANNER_ADD.hy, ...COURSE_EDITOR.hy, ...COURSE_RAG_SOURCES.hy },
  az: { ...TRAFFIC.az, ...PLANNER_ADD.az, ...COURSE_EDITOR.az, ...COURSE_RAG_SOURCES.az },
};

// Native names for the language picker in AdminLayout.
export const ADMIN_LANG_NAMES: Record<AdminLang, string> = {
  ka: 'ქართული', en: 'English', de: 'Deutsch', es: 'Español', fr: 'Français',
  uk: 'Українська', tr: 'Türkçe', hy: 'Հայերեն', az: 'Azərbaycanca',
};
