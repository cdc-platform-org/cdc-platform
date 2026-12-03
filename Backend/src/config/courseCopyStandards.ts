/**
 * Wording standards for course copy (descriptions, badges, marketing text) in all 9 site languages.
 * Exports: COURSE_COPY_RULES_TEXT, FREE_LESSONS_FORMULA, findForbiddenCopy.
 *
 * Standard: the free offer is "free lessons for N days" - never a "free N-day trial".
 * Used by the admin course-agent API (rejects non-compliant descriptions) and meant to be injected into the
 * admin assistant "Iako" prompt, so future description updates keep the wording.
 */

export const FREE_LESSONS_FORMULA: Record<string, string> = {
  ka: 'უფასო გაკვეთილები {{days}} დღით',
  en: 'Free lessons for {{days}} days',
  de: '{{days}} Tage kostenlose Lektionen',
  es: 'Lecciones gratis durante {{days}} días',
  fr: 'Leçons gratuites pendant {{days}} jours',
  uk: 'Безкоштовні уроки на {{days}} днів',
  tr: '{{days}} gün ücretsiz dersler',
  hy: 'Անվճար դասեր {{days}} օրով',
  az: '{{days}} günlük pulsuz dərslər',
};

// "free N-day trial" phrasings per language (N = any number).
const FORBIDDEN: Record<string, RegExp[]> = {
  ka: [/\d+\s?-?\s?დღიანი\s+(უფასო\s+)?(საცდელი|ტესტირება|პერიოდი)/i, /უფასო\s+\d+\s?-?\s?დღიანი/i, /საცდელი\s+პერიოდი/i],
  en: [/free\s+\d+[\s-]?day\s+trial/i, /\d+[\s-]?day\s+free\s+trial/i, /free\s+trial\s+(period|for\s+\d+\s+days)/i],
  de: [/\d+[\s-]?tägig\w*\s+(kostenlos\w*\s+)?(testphase|test|probe)/i, /\d+\s+tage\s+kostenlos\s+testen/i],
  es: [/prueba\s+gratuita\s+de\s+\d+\s+d[ií]as/i, /\d+\s+d[ií]as\s+de\s+prueba\s+gratis/i],
  fr: [/essai\s+gratuit\s+de\s+\d+\s+jours/i, /\d+\s+jours\s+d['’]essai\s+gratuit/i],
  uk: [/\d+[\s-]?денн\S+\s+безкоштовн\S+\s+пробн\S+/i, /безкоштовн\S+\s+пробн\S+\s+(версія|період)/i],
  tr: [/\d+\s+günlük\s+ücretsiz\s+deneme/i, /ücretsiz\s+\d+\s+günlük\s+deneme/i],
  hy: [/\d+[\s-]?օրյա\s+անվճար\s+փորձ\S*/i],
  az: [/\d+\s+günlük\s+pulsuz\s+sınaq/i, /pulsuz\s+\d+\s+günlük\s+sınaq/i],
};

// Returns the offending phrases found in `text` (empty = compliant). `locale` limits the check to that language.
export function findForbiddenCopy(text: string, locale?: string): string[] {
  const langs = locale && FORBIDDEN[locale] ? [locale] : Object.keys(FORBIDDEN);
  const found: string[] = [];
  for (const l of langs) for (const re of FORBIDDEN[l]) {
    const m = re.exec(text);
    if (m) found.push(m[0]);
  }
  return found;
}

// Rules text for assistant prompts (admin bot "Iako") that rewrite or translate course copy.
export const COURSE_COPY_RULES_TEXT = `COURSE COPY STANDARDS (apply to every description, badge and translation, in all 9 site languages)
- Never write "free N-day trial" (or any equivalent: "7-day free trial", "7-დღიანი უფასო საცდელი", "essai gratuit de 7 jours", ...).
- Always use the formula "free lessons for N days". Natural wording per language:
${Object.entries(FREE_LESSONS_FORMULA).map(([l, f]) => `  ${l}: ${f}`).join('\n')}
- When updating or translating a description, keep this formula and do not weaken it back to "trial".
- AI-led courses must keep saying: led by an AI teacher, knowledge refreshed every 7 days, learnable in any site language.`;
