// Fitting model text to the plan's limits: small overruns are cut cleanly, big ones go back to the model (except on the final try).
import { MAX_JOIN_FACTOR, fitBlockAnswer, fitBullets, fitOutlineAnswer, fitPlanBullets, fitToSentence, fitWords, stripLinks } from '../fitText';
import { MAX_BULLETS, TEXT_LIMITS, planSchema, slideSchema } from '../plan';

// Dropped bullets are logged; every test gets a fresh spy so one test cannot restore another's.
let warn: jest.SpyInstance;
beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => warn.mockRestore());

describe('fitToSentence', () => {
  it('leaves text under the limit alone (whitespace collapsed)', () => expect(fitToSentence(' ერთი.  ორი. ', 20)).toBe('ერთი. ორი.'));
  it('cuts at the last sentence end that fits', () => expect(fitToSentence('Aaaa bbbb. Cccc dddd! Eeee ffff gggg.', 25)).toBe('Aaaa bbbb. Cccc dddd!'));
  it('does not take a period inside a token on the boundary as a sentence end', () => expect(fitToSentence('a'.repeat(20) + ' v2.5 rest', 24)).toBe('a'.repeat(20)));
  it('falls back to a word boundary when no sentence end is in the second half', () => expect(fitToSentence('a. ' + 'word '.repeat(20), 30)).toMatch(/^a\. (word ?)+$/));
});

describe('fitWords', () => {
  it('cuts at a space and drops a dangling comma', () => expect(fitWords('one two three, four five', 16)).toBe('one two three'));
});

describe('fitBlockAnswer', () => {
  const slide = (narration: string) => ({ role: 'explain', kind: 'bullets', title: 'T', bullets: [], narration });
  it('throws for a narration more than 20% over 900 before the final try, and cuts it on the final try', () => {
    const raw = { slides: [slide('ა'.repeat(1200))], checkpoint: {} };
    expect(() => fitBlockAnswer(raw, false)).toThrow(/slide 1 has 1200 characters/);
    const fitted = fitBlockAnswer(raw, true) as { slides: { narration: string }[] };
    expect(fitted.slides[0].narration.length).toBeLessThanOrEqual(900);
  });
  it('returns non-object answers unchanged for the schema to reject', () => expect(fitBlockAnswer('x', true)).toBe('x'));

  // Live failure: "The AI answer did not fit the lesson format: slides.1.bullets: Too big: expected array to have <=4 items" (an example
  // slide with one bullet per step, on all three tries). The list is fitted on EVERY try, so the block is never asked again for it.
  it('brings an example slide with 6 bullets down to the schema cap on the first try', () => {
    const six = ['ნაბიჯი 1', 'ნაბიჯი 2', 'ნაბიჯი 3', 'ნაბიჯი 4', 'ნაბიჯი 5', 'ნაბიჯი 6'];
    const raw = { slides: [slide('ა'.repeat(700)), { ...slide('ა'.repeat(700)), role: 'example', bullets: six }], checkpoint: {} };
    const fitted = fitBlockAnswer(raw, false) as { slides: { bullets: string[] }[] };
    expect(fitted.slides[1].bullets).toHaveLength(MAX_BULLETS);
    expect(fitted.slides[1].bullets.join(' ')).toContain('ნაბიჯი 6'); // joined, not dropped
    expect(slideSchema.safeParse({ ...raw.slides[1], bullets: fitted.slides[1].bullets }).success).toBe(true);
  });

  it('asks again before the final try when bullets would be LOST, and drops them only on the final try', () => {
    const long = (n: number) => `${n} ${'ბ'.repeat(58)}`; // 60 characters: no two fit one 110-character bullet
    const raw = { slides: [slide('ა'.repeat(700)), { ...slide('ა'.repeat(700)), bullets: [1, 2, 3, 4, 5, 6].map(long) }], checkpoint: {} };
    expect(() => fitBlockAnswer(raw, false)).toThrow(/slide 2 has more bullets than fit on screen; write at most 3 bullets/);
    const fitted = fitBlockAnswer(raw, true) as { slides: { bullets: string[] }[] };
    expect(fitted.slides[1].bullets).toEqual([1, 2, 3, 4].map(long));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped 2 bullet(s)'));
  });
});

describe('fitBullets', () => {

  it('leaves a list within the cap as it was (whitespace collapsed)', () => {
    expect(fitBullets([' one  two ', 'three'])).toEqual(['one two', 'three']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('joins the shortest neighbouring pair first, keeps the order and keeps every word', () => {
    const fitted = fitBullets(['Open the editor.', 'Type let x = 5', 'Run it', 'See 5 printed', 'Change it to 7']) as string[];
    expect(fitted).toEqual(['Open the editor.', 'Type let x = 5', 'Run it; See 5 printed', 'Change it to 7']);
  });

  it('drops a trailing period before a join, so the bullet does not read "a.; b"', () => {
    expect(fitBullets(['a.', 'b', 'c', 'd', 'e'])).toEqual(['a; b', 'c', 'd', 'e']);
  });

  it('removes empty and repeated bullets before joining anything', () => {
    expect(fitBullets(['One', '  ', 'one', 'Two', 'Three', 'Four'])).toEqual(['One', 'Two', 'Three', 'Four']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('never joins past the character limit; only then drops the last bullets, and says so in the log', () => {
    const long = (n: number) => `${n} ${'w'.repeat(TEXT_LIMITS.bullet - 10)}`;
    const fitted = fitBullets([1, 2, 3, 4, 5, 6].map(long)) as string[];
    expect(fitted).toEqual([1, 2, 3, 4].map(long));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('dropped 2 bullet(s)'));
  });

  // Shortest-pair-first joins e+f, after which no pair fits; the fewest-groups packing [a;e, f;b, c, d] keeps every bullet.
  it('falls back to packing when shortest-pair joining gets stuck, instead of dropping a bullet', () => {
    const [a, e, f, b, c, d] = ['a'.repeat(60), 'e'.repeat(24), 'f'.repeat(24), 'b'.repeat(60), 'c'.repeat(60), 'd'.repeat(60)];
    expect(fitBullets([a, e, f, b, c, d])).toEqual([`${a}; ${e}`, `${f}; ${b}`, c, d]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes the model\'s own step numbers off when steps are joined (the renderer numbers them), and only then', () => {
    expect(fitBullets(['1. Open CDC', '2. Pick the tool', '3. Upload', '4. Edit', '5. Export', '6. Share'])).toEqual(['Open CDC', 'Pick the tool', 'Upload; Edit', 'Export; Share']);
    expect(fitBullets(['1. Open CDC', '2. Pick the tool'])).toEqual(['1. Open CDC', '2. Pick the tool']);
  });

  it('removes links before joining, so a link-only bullet disappears instead of leaving "Run it;"', () => {
    expect(fitBullets(['Run it', 'www.acme.com', 'Check', 'Save', 'Close'], MAX_BULLETS, TEXT_LIMITS.bullet, stripLinks)).toEqual(['Run it', 'Check', 'Save', 'Close']);
  });

  it('cuts an over-long bullet at a word before counting', () => {
    const [only] = fitBullets(['word '.repeat(40)]) as string[];
    expect(only.length).toBeLessThanOrEqual(TEXT_LIMITS.bullet);
  });

  it('honours a different cap and character limit (lesson video storyboard)', () => {
    const fitted = fitBullets(['a', 'b', 'c', 'd', 'e', 'f'], 3, 220) as string[];
    expect(fitted).toHaveLength(3);
    expect(fitted.join('; ')).toBe('a; b; c; d; e; f');
  });

  it('returns a value that is not a list of strings unchanged, for the schema to reject', () => {
    expect(fitBullets('x')).toBe('x');
    const mixed = ['a', 2, 'c', 'd', 'e'];
    expect(fitBullets(mixed)).toBe(mixed);
    expect(fitBullets(undefined)).toBeUndefined();
  });

  it('leaves a runaway list (more than 16x the cap) unchanged for the schema to reject, instead of joining it', () => {
    const runaway = Array.from({ length: MAX_BULLETS * MAX_JOIN_FACTOR + 1 }, (_, i) => `${i}`);
    expect(fitBullets(runaway)).toBe(runaway);
    expect(fitBullets(runaway.slice(1))).toHaveLength(MAX_BULLETS);
  });
});

describe('fitPlanBullets', () => {
  it('fits every slide of a whole plan so planSchema accepts it', () => {
    const slides = [
      { kind: 'title', title: 'T', bullets: [], narration: 'n' },
      { kind: 'bullets', title: 'K', bullets: ['a', 'b', 'c', 'd', 'e'], narration: 'n' },
    ];
    expect(planSchema.safeParse({ slides, checkpoints: [] }).success).toBe(false);
    expect(planSchema.safeParse(fitPlanBullets({ slides, checkpoints: [] })).success).toBe(true);
  });
  it('returns non-object answers unchanged', () => expect(fitPlanBullets(null)).toBeNull());
});

describe('fitOutlineAnswer', () => {
  it('cuts a slightly long intro', () => {
    const fitted = fitOutlineAnswer({ intro: 'გამარჯობა. '.repeat(90), blocks: [] }, false) as { intro: string };
    expect(fitted.intro.length).toBeLessThanOrEqual(900);
    expect(fitted.intro.endsWith('.')).toBe(true);
  });
});
