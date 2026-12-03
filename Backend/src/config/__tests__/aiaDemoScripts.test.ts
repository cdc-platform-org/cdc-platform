// Aia's presentation scripts must stay inside the platform's wording rules
// (courseCopyStandards: never a "free N-day trial"), carry the right Aia name
// per language (CLAUDE.md), exist for every explanation language and contain
// no numbers that could drift from the real limits.
import { findForbiddenCopy, COURSE_COPY_RULES_TEXT } from '../courseCopyStandards';
import { DEMO_SCRIPTS, PLATFORM_FACTS, SOURCE_LANGUAGES, getDemoScript } from '../languageTeacher';
import { aboutAiaFacts } from '../../services/languageTeacher/prompts';

// avatarName in Frontend/public/locales/*/liveAvatar.json: ka = აია, Latin scripts = Aia, hy = Այա, uk = Айя.
const AIA_NAME: Record<string, string> = { ka: 'აია', en: 'Aia', de: 'Aia', es: 'Aia', fr: 'Aia', tr: 'Aia', az: 'Aia', hy: 'Այա', uk: 'Айя' };

describe('Aia demo scripts', () => {
  it('exist for every explanation language of the site', () => {
    for (const { code } of SOURCE_LANGUAGES) {
      const script = DEMO_SCRIPTS[code];
      expect(script).toBeDefined();
      expect(script.intro.length).toBeGreaterThan(300);
      expect(script.closing.length).toBeGreaterThan(120);
    }
    expect(Object.keys(DEMO_SCRIPTS).sort()).toEqual(SOURCE_LANGUAGES.map((l) => l.code).sort());
  });

  it('use the right Aia name in each language, in the intro', () => {
    for (const [code, name] of Object.entries(AIA_NAME)) expect(DEMO_SCRIPTS[code].intro).toContain(name);
    // The old names must never come back.
    for (const { intro, closing } of Object.values(DEMO_SCRIPTS)) expect(`${intro} ${closing}`).not.toMatch(/Anna|IMIAKO/);
  });

  it('follow the course copy standards: no "free N-day trial" wording in any language', () => {
    for (const [code, { intro, closing }] of Object.entries(DEMO_SCRIPTS)) {
      expect(findForbiddenCopy(`${intro} ${closing}`, code)).toEqual([]);
      expect(findForbiddenCopy(`${intro} ${closing}`)).toEqual([]);
    }
  });

  it('say nothing about prices and contain no figures that could drift from limits.ts', () => {
    for (const { intro, closing } of Object.values(DEMO_SCRIPTS)) {
      expect(`${intro} ${closing}`).not.toMatch(/\d/);
      expect(`${intro} ${closing}`).not.toMatch(/[$€₾]|GEL|USD|EUR/);
    }
  });

  it('the Georgian opening covers who she is, the four skills and what sets her apart; the closing thanks the jury', () => {
    const ka = DEMO_SCRIPTS.ka;
    for (const word of ['აია', 'საუბარ', 'მოსმენ', 'კითხვ', 'წერ', 'მშობლიურ', 'ტონებ', 'არტიკლ', 'ხარჯ', 'ლიმიტ']) expect(ka.intro).toContain(word);
    for (const word of ['ჟიურის', 'მადლობა', 'დრო', 'კითხვებისთვის', 'ინტერესისთვის']) expect(ka.closing).toContain(word);
  });

  it('falls back to English for a language without a script', () => {
    expect(getDemoScript('ka')).toBe(DEMO_SCRIPTS.ka);
    expect(getDemoScript('xx')).toBe(DEMO_SCRIPTS.en);
  });
});

describe('Aia demo facts', () => {
  it('stay compliant with the course copy rules and never mention prices or trials', () => {
    const facts = aboutAiaFacts();
    expect(findForbiddenCopy(facts)).toEqual([]);
    expect(facts).not.toMatch(/trial|price|\$|GEL|USD/i);
    expect(COURSE_COPY_RULES_TEXT).toContain('free lessons for N days'); // the standard these tests protect still exists
  });
});

describe('Platform facts (what Aia knows about the CDC platform)', () => {
  const all = PLATFORM_FACTS.join(' ');

  it('cover the areas of the platform she must know, in one maintained list', () => {
    for (const area of ['nine languages', 'online courses', 'live trainings', 'exams', 'mentorship', 'AI-led courses', 'refreshed every 7 days', 'catalog of AI tools', 'Aia', 'Iako', 'digital-product store', 'freelance gigs', 'forum']) {
      expect(all).toContain(area);
    }
    expect(all).toContain('not sure');
  });

  it('names Iako in Georgian too, so the playful nod can be made in Georgian', () => {
    expect(all).toContain('იაკო');
  });

  it('follow the course copy standards and promise nothing about money', () => {
    for (const fact of PLATFORM_FACTS) expect(findForbiddenCopy(fact)).toEqual([]);
    expect(all).not.toMatch(/trial|price|discount|\$|GEL|USD/i);
  });

  it('are what the demo prompt is built from', () => {
    const facts = aboutAiaFacts();
    for (const fact of PLATFORM_FACTS) expect(facts).toContain(fact);
  });
});
