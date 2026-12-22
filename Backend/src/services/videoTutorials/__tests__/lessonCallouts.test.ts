/** Which callout cards a lesson video gets (key term, source, takeaway), when they show, and what of them a learner may see. */
const mockResolve = jest.fn();
jest.mock('../../courseRagGeneration/sourceStatus', () => ({ ...jest.requireActual('../../courseRagGeneration/sourceStatus'), resolveSources: (...a: unknown[]) => mockResolve(...a) }));

import { CALLOUT_SECONDS, MAX_CALLOUTS, planCallouts, timeCallouts } from '../lessonCallouts';
import { lessonInteractiveVideos } from '../lessonInteractive';
import { lessonVideoOverlays } from '../lessonOverlays';
import type { TutorialPlan, TutorialSlide } from '../plan';
import { frameSvg } from '../slideSvg';

const slide = (title: string, narration: string, extra: Partial<TutorialSlide> = {}): TutorialSlide => ({ kind: 'bullets', title, bullets: [], narration, ...extra });
const planOf = (...slides: TutorialSlide[]) => ({ slides, checkpoints: [] }) as unknown as TutorialPlan;
const passage = (id: string, content: string, cited = true) => ({ id, sourceKey: `${id}.md`, documentId: `doc-${id}`, title: `Document ${id}`, kind: 'document' as const, content, cited });
const doc = { sourceKey: 'g.md', documentId: 'g1', title: 'Glossary' };

const plan = planOf(
  slide('Welcome', 'Conversion rate is our topic today.', { kind: 'title' }),
  slide('Counting sales', 'We count every visit. The conversion rate tells how many visits end in a sale.', { bullets: ['visits', 'orders'] }),
  slide('Checkout friction and delivery costs', 'Let us look at the basket.', { bullets: ['Hidden delivery costs', 'Long checkout forms'] }),
  slide('Remember', 'Keep the form short.', { role: 'remember', bullets: ['Short forms sell more', 'second'] }),
);
const friction = passage('S1', 'Opening words about something else. Hidden delivery costs and a long checkout form cause friction. People leave the basket.');

describe('planCallouts', () => {
  it('one card per slide: the term where it is first said, the matching source, the takeaway', () => {
    const cards = planCallouts(plan, { keyTerms: [{ term: 'Conversion rate', definition: 'Sales divided by visits.', documents: [doc] }], passages: [friction] });
    expect(cards.map((c) => [c.slide, c.caption, c.kind, c.title])).toEqual([
      [1, 1, 'term', 'Conversion rate'], // not on the title slide, and at the line that says it
      [2, 0, 'source', 'Document S1'],
      [3, 0, 'takeaway', 'Remember'],
    ]);
    expect(cards[0]).toMatchObject({ text: 'Sales divided by visits.', source: 'Glossary', documents: [{ sourceKey: 'g.md', documentId: 'g1' }] });
    expect(cards[1].text).toMatch(/^Hidden delivery costs/); // the sentence about the slide, not the opening of the passage
    expect(cards[1].documents).toEqual([{ sourceKey: 'S1.md', documentId: 'doc-S1' }]);
    expect(cards[2].text).toBe('Short forms sell more');
  });

  it('no invented citations: a passage that does not match, or was not cited, gives no card; a term never said gives none', () => {
    const other = passage('S2', 'Annual report of the gardening club, with flowers.');
    const cards = planCallouts(plan, { keyTerms: [{ term: 'Churn', definition: 'x' }], passages: [other, { ...friction, cited: false }] });
    expect(cards.map((c) => c.kind)).toEqual(['takeaway']);
    expect(planCallouts(plan, null).map((c) => c.kind)).toEqual(['takeaway']);
  });

  it('finds a Georgian term in another case ending', () => {
    const ka = planOf(slide('შესავალი', 'დღეს ვისაუბროთ კონვერსიის შესახებ.'));
    expect(planCallouts(ka, { keyTerms: [{ term: 'კონვერსია', definition: 'გაყიდვების წილი.' }], passages: [] })).toHaveLength(1);
  });

  it('is limited in number and in text length', () => {
    const many = planOf(...Array.from({ length: 30 }, () => slide('Remember', 'Line.', { role: 'remember', bullets: ['word '.repeat(200)] })));
    const cards = planCallouts(many, null);
    expect(cards).toHaveLength(MAX_CALLOUTS);
    expect(cards.every((c) => c.text.length <= 280 && c.text.endsWith('…'))).toBe(true);
  });
});

describe('timeCallouts', () => {
  const cards = [{ slide: 1, caption: 1, kind: 'term' as const, title: 'a', text: '' }, { slide: 2, caption: 0, kind: 'source' as const, title: 'b', text: '' }, { slide: 3, caption: 0, kind: 'takeaway' as const, title: 'c', text: '' }];
  const cues = [0, 5, 8, 12, 40].map((start) => ({ start, end: start + 2, text: 'x' }));
  it('starts with its caption line and ends before the next card', () => {
    expect(timeCallouts(cards, plan, cues).map((c) => [c.start, c.end])).toEqual([[8, 12], [12, 12 + CALLOUT_SECONDS], [40, 40 + CALLOUT_SECONDS]]);
  });
  it('leaves out a card whose line was not rendered', () => {
    expect(timeCallouts(cards, plan, cues.slice(0, 3)).map((c) => c.title)).toEqual(['a']);
    expect(timeCallouts([{ ...cards[0], slide: 99 }], plan, cues)).toEqual([]);
  });
});

describe('what a learner gets', () => {
  const card = (title: string, documents?: object[]) => ({ slide: 1, caption: 0, kind: 'term', title, text: 't', start: 1, end: 9, ...(documents ? { documents } : {}) });
  const video = (mp4Url: string, more: object = {}) => ({ mp4Url, seconds: 60, checkpoints: [], renderedAt: 'x', ...more });
  const captions = [{ start: 0, end: 2, text: 'Hi' }];
  const gone = { sourceKey: 'gone.md', documentId: 'd2' };
  const live = { sourceKey: 'live.md', documentId: 'd1' };
  const lesson = { generatedContent: { interactive: {
    en: video('en.mp4', { captions, callouts: [card('kept', [live]), card('withdrawn', [gone]), card('both', [live, gone]), card('own')], voices: { Kore: video('kore.mp4', { captions, callouts: [card('kept', [live])] }) } }),
    ka: video('old.mp4'),
  } } };
  beforeEach(() => mockResolve.mockReset().mockResolvedValue({ statuses: [{ ...live, state: 'live' }, { ...gone, state: 'removed' }], liveRows: new Map() }));

  it('all languages and voices by file; cards of withdrawn documents and server fields are left out; old videos are absent', async () => {
    const overlays = await lessonVideoOverlays(lesson);
    expect(Object.keys(overlays).sort()).toEqual(['en.mp4', 'kore.mp4']);
    expect(overlays['en.mp4'].captions).toEqual(captions);
    expect(overlays['en.mp4'].callouts.map((c) => c.title)).toEqual(['kept', 'own']);
    expect(Object.keys(overlays['en.mp4'].callouts[0]).sort()).toEqual(['end', 'kind', 'start', 'text', 'title']);
  });

  it('keeps the captions when the documents cannot be checked, without the cards that depend on them', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockResolve.mockRejectedValue(new Error('db down'));
    const overlays = await lessonVideoOverlays(lesson);
    expect(overlays['en.mp4'].captions).toHaveLength(1);
    expect(overlays['en.mp4'].callouts.map((c) => c.title)).toEqual(['own']);
    warn.mockRestore();
    expect(await lessonVideoOverlays({ generatedContent: null })).toEqual({});
  });

  it('the curriculum only says that captions exist', () => {
    const shown = lessonInteractiveVideos(lesson);
    expect(shown.en).toMatchObject({ hasCaptions: true, voices: { Kore: { hasCaptions: true } } });
    expect(shown.ka).not.toHaveProperty('hasCaptions');
    expect(JSON.stringify(shown)).not.toMatch(/callouts|"captions"|live\.md/);
  });
});

test('frameSvg draws the caption unless the player does; everything else stays where it was', () => {
  const input = { slide: slide('Title', 'x', { bullets: ['one'] }), caption: 'SPOKEN LINE', captionIndex: 0, captionCount: 1, slideIndex: 0, slideCount: 1, language: 'en' as const };
  const burned = frameSvg(input);
  const clean = frameSvg({ ...input, burnCaption: false });
  expect(burned).toContain('SPOKEN LINE');
  expect(clean).not.toContain('SPOKEN LINE');
  const texts = (svg: string) => svg.match(/<text[^>]*>[^<]*<\/text>/g)!.filter((l) => !l.includes('SPOKEN LINE'));
  expect(texts(clean)).toEqual(texts(burned));
});
