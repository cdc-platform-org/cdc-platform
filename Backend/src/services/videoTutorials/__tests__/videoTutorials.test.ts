import { formatSrt, splitCaptions } from '../script';
import { audioGraph } from '../render';
import { frameSvg, visibleBullets } from '../slideSvg';
import { templatePlan } from '../draft';
import { TUTORIAL_LANGUAGES, planSchema, withTimestamps } from '../plan';
import { NARRATION } from '../../learning/lessonNarration';
import { sniffAudioKind } from '../../storage/mediaSniff';

describe('splitCaptions', () => {
  it('makes one caption per sentence across paragraphs', () => {
    expect(splitCaptions('Hello there. This is it!\n\nSecond paragraph?')).toEqual(['Hello there.', 'This is it!', 'Second paragraph?']);
  });
  it('cuts a very long sentence below the caption limit and keeps Georgian text', () => {
    const long = `${'გამარჯობა, ეს არის ძალიან გრძელი წინადადება, '.repeat(6)}ბოლო.`;
    const lines = splitCaptions(long);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every((l) => l.length <= 110)).toBe(true);
  });
  it('drops lines without letters or digits', () => {
    expect(splitCaptions('...\n\nOk.')).toEqual(['Ok.']);
  });
});

describe('formatSrt', () => {
  it('writes numbered cues with comma milliseconds', () => {
    expect(formatSrt([{ start: 0, end: 1.5, text: 'A' }, { start: 3661.25, end: 3662, text: 'B' }])).toBe(
      '1\n00:00:00,000 --> 00:00:01,500\nA\n\n2\n01:01:01,250 --> 01:01:02,000\nB\n'
    );
  });
});

describe('audioGraph', () => {
  it('without music only masters the voice', () => {
    expect(audioGraph(30, null)).not.toContain('amix');
  });
  it('with music loops, fades out at the end and ducks under the voice', () => {
    const g = audioGraph(30, { volume: 0.15 });
    expect(g).toContain('volume=0.150');
    expect(g).toContain('afade=t=out:st=27.50:d=2.5');
    expect(g).toContain('sidechaincompress');
  });
  it('clamps the volume to 0..1', () => {
    expect(audioGraph(10, { volume: 5 })).toContain('volume=1.000');
  });
});

const facts = { key: 'tool:x', kind: 'tool' as const, title: { ka: 'ხელსაწყო', en: 'Tool' }, description: { ka: 'აღწერა.', en: 'Does things. Fast.' }, features: { ka: [], en: ['Fast', 'Easy'] }, pricing: { ka: '', en: '10 ₾' } };

describe('frameSvg', () => {
  const slide = { kind: 'bullets' as const, title: 'A <b> & C', bullets: ['one', 'two', 'three'], narration: 'x' };
  it('is a 1920x1080 frame and escapes markup in titles, bullets and captions', () => {
    const svg = frameSvg({ slide, caption: 'say "<script>"', captionIndex: 0, captionCount: 3, slideIndex: 0, slideCount: 2, language: 'en' });
    expect(svg).toContain('width="1920" height="1080"');
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;script&gt;');
  });
  it('reveals bullets while the slide is spoken', () => {
    expect([0, 1, 2].map((i) => visibleBullets(3, i, 3))).toEqual([1, 2, 3]);
    expect(visibleBullets(0, 0, 1)).toBe(0);
  });
  it('draws every slide kind in every language without throwing', () => {
    for (const language of TUTORIAL_LANGUAGES) for (const kind of ['title', 'bullets', 'steps', 'callout'] as const)
      expect(frameSvg({ slide: { ...slide, kind }, caption: 'Hi', captionIndex: 0, captionCount: 1, slideIndex: 0, slideCount: 1, language })).toContain('</svg>');
  });
});

describe('languages', () => {
  it('has a narration voice for every tutorial language', () => {
    for (const language of TUTORIAL_LANGUAGES) expect(NARRATION[language].voice).toMatch(/Neural$/);
  });
});

describe('templatePlan', () => {
  it('builds a valid plan in the item language, English facts for languages without phrases', () => {
    const en = templatePlan(facts, 'en');
    expect(planSchema.safeParse(en).success).toBe(true);
    expect(en.slides.map((s) => s.narration).join(' ')).toContain('Fast. Easy.');
    expect(templatePlan(facts, 'ka').slides[0].narration).toContain('ხელსაწყო');
    expect(planSchema.safeParse(templatePlan(facts, 'de')).success).toBe(true);
  });
});

describe('planSchema', () => {
  const slide = { kind: 'title', title: 'T', bullets: [], narration: 'Hello.' };
  const cp = { afterSlide: 0, question: 'Q?', options: ['a', 'b'], correctIndex: 1, praiseText: 'Yes', explanationText: 'Because' };
  it('accepts a plan with a checkpoint', () => {
    expect(planSchema.safeParse({ slides: [slide], checkpoints: [cp] }).success).toBe(true);
  });
  it('rejects a correct answer outside the options and a checkpoint past the last slide', () => {
    expect(planSchema.safeParse({ slides: [slide], checkpoints: [{ ...cp, correctIndex: 2 }] }).success).toBe(false);
    expect(planSchema.safeParse({ slides: [slide], checkpoints: [{ ...cp, afterSlide: 1 }] }).success).toBe(false);
  });
});

describe('withTimestamps', () => {
  const cp = (afterSlide: number) => ({ afterSlide, question: 'Q', options: ['a', 'b'], correctIndex: 0, praiseText: 'p', explanationText: 'e' });
  it('puts each question at the end of its slide, sorted by time', () => {
    const out = withTimestamps([cp(2), cp(0)], [{ start: 0, end: 4.123 }, { start: 4.123, end: 9 }, { start: 9, end: 15.5 }]);
    expect(out.map((c) => c.timestampSec)).toEqual([4.12, 15.5]);
    expect(out.map((c) => c.afterSlide)).toEqual([0, 2]);
  });
});

describe('sniffAudioKind', () => {
  it('recognises the four allowed formats and refuses others', () => {
    expect(sniffAudioKind(Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x00\x00\x00', 'latin1'))).toBe('mp3');
    expect(sniffAudioKind(Buffer.from('RIFF0000WAVEfmt ', 'latin1'))).toBe('wav');
    expect(sniffAudioKind(Buffer.from('OggS\x00\x02\x00\x00\x00\x00\x00\x00', 'latin1'))).toBe('ogg');
    expect(sniffAudioKind(Buffer.from('\x00\x00\x00\x20ftypM4A \x00\x00', 'latin1'))).toBe('m4a');
    expect(sniffAudioKind(Buffer.from('MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00', 'latin1'))).toBeNull();
  });
});
