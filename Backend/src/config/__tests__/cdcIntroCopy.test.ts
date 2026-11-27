// The public "What is CDC / why learn with us" block (home + About) must follow
// the platform's wording standards in every language: no "free N-day trial"
// phrasing (courseCopyStandards), no prices or offers, the right Aia name, the
// AI-led-course formula (AI teacher, refreshed every 7 days, any site language),
// and exactly the structure the UI renders. Reads the Frontend files as text, so
// no frontend build is needed (same approach as aiToolOfferSync.test.ts).
import fs from 'fs';
import path from 'path';
import { findForbiddenCopy } from '../courseCopyStandards';
import { SOURCE_LANGUAGES } from '../languageTeacher';

const frontend = path.resolve(__dirname, '../../../../Frontend');
const localesDir = path.join(frontend, 'public/locales');

// avatarName in Frontend/public/locales/*/liveAvatar.json (CLAUDE.md): ka = აია, Latin scripts = Aia, hy = Այա, uk = Айя.
const AIA_NAME: Record<string, string> = { ka: 'აია', en: 'Aia', de: 'Aia', es: 'Aia', fr: 'Aia', tr: 'Aia', az: 'Aia', hy: 'Այա', uk: 'Айя' };

type Copy = {
  eyebrow: string; whatTitle: string; whatText: string; whatTextShort: string; itemsLabel: string;
  items: Record<string, { title: string; text: string }>;
  whyTitle: string; whyIntro: string;
  advantages: Record<string, { title: string; short: string; text: string }>;
  learnMore: string; ctaCourses: string; ctaTools: string;
  video: Record<string, string>;
};

const load = (locale: string): Copy => JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'cdcIntro.json'), 'utf8'));
const strings = (value: unknown): string[] => (typeof value === 'string' ? [value] : Object.values(value as object).flatMap(strings));
const keysIn = (file: string, list: 'INTRO_ITEMS' | 'INTRO_ADVANTAGES'): string[] => {
  const source = fs.readFileSync(path.join(frontend, 'src/components/cdcIntro', file), 'utf8');
  const block = source.match(new RegExp(`export const ${list}[^=]*=\\s*\\[([\\s\\S]*?)\\n\\];`));
  if (!block) throw new Error(`${list} not found in ${file}`);
  return [...block[1].matchAll(/key: '(\w+)'/g)].map((m) => m[1]);
};

const LOCALES = SOURCE_LANGUAGES.map((l) => l.code);

describe('cdcIntro copy (home + About block)', () => {
  it('exists for every site language', () => {
    expect(fs.readdirSync(localesDir).sort()).toEqual([...LOCALES].sort());
    for (const locale of LOCALES) expect(fs.existsSync(path.join(localesDir, locale, 'cdcIntro.json'))).toBe(true);
  });

  it('has exactly seven areas and four advantages, matching the UI structure', () => {
    const items = keysIn('introData.ts', 'INTRO_ITEMS');
    const advantages = keysIn('introData.ts', 'INTRO_ADVANTAGES');
    expect(items).toHaveLength(7);
    expect(advantages).toEqual(['aiTeacher', 'aia', 'proof', 'work']);
    for (const locale of LOCALES) {
      const copy = load(locale);
      expect(Object.keys(copy.items).sort()).toEqual([...items].sort());
      expect(Object.keys(copy.advantages).sort()).toEqual([...advantages].sort());
      for (const text of strings(copy)) expect(text.trim().length).toBeGreaterThan(1);
    }
  });

  it.each(LOCALES)('%s: follows the course copy standards (no "free N-day trial", no prices or offers)', (locale) => {
    const all = strings(load(locale)).join(' \n ');
    expect(findForbiddenCopy(all, locale)).toEqual([]);
    expect(findForbiddenCopy(all)).toEqual([]);
    expect(all).not.toMatch(/[$€₾£]|\bGEL\b|\bUSD\b|\bEUR\b|\d\s?%/);
    // The only figure allowed is the 7-day refresh of AI-led courses.
    expect(all.replace(/\b7\b/g, '')).not.toMatch(/\d/);
  });

  it.each(LOCALES)('%s: AI-led course advantage keeps the standard formula (AI teacher, every 7 days, nine languages)', (locale) => {
    const { aiTeacher } = load(locale).advantages;
    expect(aiTeacher.short).toMatch(/\b7\b/);
    expect(aiTeacher.text).toMatch(/\b7\b/);
  });

  it.each(LOCALES)('%s: names the AI teacher correctly and never with a retired name', (locale) => {
    const copy = load(locale);
    const name = AIA_NAME[locale];
    expect(copy.advantages.aia.title).toContain(name);
    expect(copy.advantages.aia.text).toContain(name);
    expect(copy.items.tools.text).toContain(name);
    expect(strings(copy).join(' ')).not.toMatch(/Anna|IMIAKO/);
  });

  // /about shows this block next to the older "ecosystem" cards: both must say the same thing about the
  // refresh of AI-led courses (every 7 days, already running), never "coming soon".
  it.each(LOCALES)('%s: About ecosystem card states the 7-day refresh, consistent with this block', (locale) => {
    const about = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'about.json'), 'utf8'));
    expect(about.ecosystem.weeklyText).toMatch(/\b7\b/);
    expect(findForbiddenCopy(about.ecosystem.weeklyText, locale)).toEqual([]);
  });

  it('has the placeholder and player strings the video component renders', () => {
    for (const locale of LOCALES) {
      expect(Object.keys(load(locale).video).sort()).toEqual(['error', 'placeholderText', 'placeholderTitle', 'play', 'retry', 'title']);
    }
  });
});
