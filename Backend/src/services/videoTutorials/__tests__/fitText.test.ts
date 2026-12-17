// Fitting model text to the plan's limits: small overruns are cut cleanly, big ones go back to the model (except on the final try).
import { fitBlockAnswer, fitOutlineAnswer, fitToSentence, fitWords } from '../fitText';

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
});

describe('fitOutlineAnswer', () => {
  it('cuts a slightly long intro', () => {
    const fitted = fitOutlineAnswer({ intro: 'გამარჯობა. '.repeat(90), blocks: [] }, false) as { intro: string };
    expect(fitted.intro.length).toBeLessThanOrEqual(900);
    expect(fitted.intro.endsWith('.')).toBe(true);
  });
});
