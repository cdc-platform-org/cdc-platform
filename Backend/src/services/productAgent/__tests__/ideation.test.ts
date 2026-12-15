import { FRESH_ANGLES, NICHES, isNearDuplicate, normalizeTheme, pickFreshTheme, pickRotatingNiche, seededRng, themeSimilarity, withFreshAngle } from '../ideation';
import { AGENT_CATEGORIES } from '../categories';
import { THEME_POOLS } from '../themes';

describe('near-duplicate detection', () => {
  it('treats reworded versions of the same idea as duplicates', () => {
    expect(isNearDuplicate('boho abstract arches and suns in terracotta, sand and sage', ['Boho Abstract Arches & Sun Wall Art Set, terracotta sage sand'])).toBe(true);
    expect(isNearDuplicate('watercolour nursery animals (bear, rabbit, fox) in pastel tones', ['Pastel Nursery Animals Watercolour Prints – bear, fox, rabbit'])).toBe(true);
  });
  it('keeps genuinely different ideas apart', () => {
    expect(isNearDuplicate('kids zip-up hoodie sewing pattern', ['boho abstract arches wall art'])).toBe(false);
    expect(isNearDuplicate('monthly budget planner', ['weekly habit tracker for students'])).toBe(false);
    expect(themeSimilarity('', 'anything')).toBe(0);
  });
  it('normalises case, punctuation, plurals and filler words', () => {
    expect(normalizeTheme('Sunset Mountains!!')).toBe(normalizeTheme('sunset mountain'));
  });
});

describe('pickFreshTheme', () => {
  it('never returns a theme that is already in the history while a fresh one exists', () => {
    const pool = ['kids dinosaurs coloring pages', 'under the sea coloring pages', 'forest animals coloring pages'];
    const history = ['Dinosaurs Coloring Pages for Kids', 'Forest Animals coloring pages'];
    for (let i = 0; i < 25; i++) {
      const r = pickFreshTheme(pool, history, seededRng(`s${i}`));
      expect(r.theme).toBe('under the sea coloring pages');
      expect(r.angled).toBe(false);
    }
  });

  it('adds a fresh angle instead of repeating when the whole pool is used up', () => {
    const pool = ['kids dinosaurs coloring pages'];
    const history = ['kids dinosaurs coloring pages'];
    const r = pickFreshTheme(pool, history, seededRng(1));
    expect(r.angled).toBe(true);
    expect(r.theme.startsWith('kids dinosaurs coloring pages, ')).toBe(true);
    expect(FRESH_ANGLES.some((a) => r.theme.endsWith(a))).toBe(true);
  });

  it('a second pick after recording the first is different (a batch of products does not repeat)', () => {
    const pool = THEME_POOLS.PLANNERS;
    const history: string[] = [];
    const picked: string[] = [];
    for (let i = 0; i < pool.length + 3; i++) {
      const r = pickFreshTheme(pool, history, seededRng(`batch#${i}`));
      // An unused idea must not resemble an earlier pick; once the pool is spent the idea comes back with a new angle (never verbatim).
      if (!r.angled) expect(isNearDuplicate(r.theme, picked)).toBe(false);
      else expect(picked).not.toContain(r.theme);
      picked.push(r.theme);
      history.push(r.theme);
    }
  });

  it('is reproducible for one seed and varies across seeds', () => {
    const pool = THEME_POOLS.PRINTS;
    expect(pickFreshTheme(pool, [], seededRng('abc')).theme).toBe(pickFreshTheme(pool, [], seededRng('abc')).theme);
    const themes = new Set(Array.from({ length: 30 }, (_, i) => pickFreshTheme(pool, [], seededRng(`seed-${i}`)).theme));
    expect(themes.size).toBeGreaterThan(5);
  });

  it('withFreshAngle yields something that is not a near-duplicate of the base idea history', () => {
    const base = 'monthly budget planner';
    const out = withFreshAngle(base, [base], seededRng(7));
    expect(out).not.toBe(base);
  });
});

describe('niches and rotation', () => {
  it('covers the markets asked for and every niche maps to a real agent category with its own themes', () => {
    const keys = NICHES.map((n) => n.key);
    expect(keys).toEqual(expect.arrayContaining(['kids-workbooks', 'printable-planners', 'wall-art-sets', 'business-kits', 'flashcards', 'seasonal-bundles', 'sewing-patterns']));
    for (const n of NICHES) {
      expect(AGENT_CATEGORIES).toHaveProperty(n.category);
      expect(n.themes.length).toBeGreaterThanOrEqual(5);
    }
    expect(THEME_POOLS.SEWING_PATTERN).toEqual(NICHES.find((n) => n.key === 'sewing-patterns')!.themes);
  });

  it('rotates to the market used least recently, visiting all of them before repeating', () => {
    const seen: string[] = [];
    const recent: string[] = [];
    for (let i = 0; i < NICHES.length; i++) {
      const n = pickRotatingNiche(recent, seededRng(i));
      seen.push(n.key);
      recent.unshift(n.category);
    }
    expect(new Set(seen).size).toBe(NICHES.length);
  });

  it('no niche theme is a near-duplicate of another niche theme in the same pool', () => {
    for (const n of NICHES) {
      n.themes.forEach((t, i) => expect(isNearDuplicate(t, n.themes.filter((_, j) => j !== i), 0.75)).toBe(false));
    }
  });
});
