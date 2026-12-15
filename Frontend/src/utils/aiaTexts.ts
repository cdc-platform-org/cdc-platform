// Admin-editable texts of the Aia landing page (SiteContent page "aia-texts", validated by Backend services/cms/aiaTextsSchema.ts).
// The keys are keys of the `aiaLanding` locale namespace. A text the admin has not changed (or left empty) falls back to the
// built-in translation, so an empty database shows exactly the old page. Overrides exist for ka and en only: other languages keep
// their own translations. Used by hooks/useAiaText.ts (the page) and components/admin/aia/AiaTextsView.tsx (the editor).
import kaDefaults from '../../public/locales/ka/aiaLanding.json';
import enDefaults from '../../public/locales/en/aiaLanding.json';

export const AIA_TEXTS_PAGE = 'aia-texts';
export type AiaTextLang = 'ka' | 'en';
export type AiaTextOverrides = Record<string, Partial<Record<AiaTextLang, string>>>;
export interface AiaTextsContent { schemaVersion: 1; texts: AiaTextOverrides }

/** Sections of the page that read their copy through useAiaText(), in page order. */
export const AIA_TEXT_SECTIONS = ['hero', 'market', 'steps', 'practical', 'passport'] as const;

function flatten(node: unknown, prefix: string, out: Record<string, string>): Record<string, string> {
  if (typeof node === 'string') out[prefix] = node;
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

export const AIA_DEFAULTS: Record<AiaTextLang, Record<string, string>> = {
  ka: flatten(kaDefaults, '', {}),
  en: flatten(enDefaults, '', {}),
};

/** Keys the admin can edit: every string of the wired sections, in the order of the Georgian file. */
export const AIA_EDITABLE_KEYS: string[] = Object.keys(AIA_DEFAULTS.ka).filter((key) => (AIA_TEXT_SECTIONS as readonly string[]).includes(key.split('.')[0]));

/** Whatever the API returned (null, partial, old shape) -> a safe map of only non-empty strings for editable keys. */
export function normalizeAiaTexts(raw: unknown): AiaTextOverrides {
  const texts = (raw as { texts?: unknown } | null)?.texts;
  const out: AiaTextOverrides = {};
  if (!texts || typeof texts !== 'object') return out;
  for (const key of AIA_EDITABLE_KEYS) {
    const entry = (texts as Record<string, unknown>)[key] as { ka?: unknown; en?: unknown } | undefined;
    const ka = typeof entry?.ka === 'string' ? entry.ka.trim() : '';
    const en = typeof entry?.en === 'string' ? entry.en.trim() : '';
    if (ka || en) out[key] = { ...(ka ? { ka } : {}), ...(en ? { en } : {}) };
  }
  return out;
}

/** The admin's text for this key and site language, or '' when the built-in translation should be used. */
export function pickAiaOverride(overrides: AiaTextOverrides, key: string, locale: string | undefined): string {
  if (locale !== 'ka' && locale !== 'en') return '';
  return overrides[key]?.[locale] ?? '';
}

/** Fills {{name}} placeholders (the same syntax the locale files use). */
export function fillAiaVars(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m)) : text;
}
