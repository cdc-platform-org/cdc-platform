/** Several caption lines in one Gemini request: grouping, caption times found from the pauses, and when lines are spoken one by one. */
import fs from 'fs';
import os from 'os';
import path from 'path';

const narrate = jest.fn();
jest.mock('../../learning/lessonNarration', () => ({
  defaultEngineFor: (language: string) => (language === 'ka' ? 'gemini' : 'azure'),
  synthesizeNarration: (...args: unknown[]) => narrate(...args),
}));
// 24 kHz 16-bit mono, as pcmToWav writes it: the length follows from the file size.
jest.mock('../../learning/lessonVideoRender', () => ({ probeDurationSeconds: async (file: string) => (jest.requireActual<typeof fs>('fs').statSync(file).size - 44) / 48_000 }));

import { GeminiTtsError, pcmToWav } from '../../ai/geminiTtsService';
import { LESSON_PIECE_LIMIT } from '../../ai/geminiSpeech';
import { speakSlide } from '../captionSpeech';
import { captionStarts, groupCaptions } from '../captionTiming';

/** A WAV of tones and pauses: positive seconds are sound, negative seconds are silence. */
function wavOf(parts: number[]): Buffer {
  return pcmToWav(Buffer.concat(parts.map((seconds) => {
    const samples = Math.round(Math.abs(seconds) * 24_000);
    const pcm = Buffer.alloc(samples * 2);
    if (seconds > 0) for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 10)), i * 2);
    return pcm;
  })));
}

describe('groupCaptions', () => {
  it('keeps every caption in order and never goes over the limit of one request', () => {
    const captions = Array.from({ length: 23 }, (_, i) => `${i} ${'ა'.repeat(60 + (i % 5) * 10)}`);
    const groups = groupCaptions(captions);
    expect(groups.flat()).toEqual(captions);
    for (const g of groups) expect(g.join(' ').length).toBeLessThanOrEqual(LESSON_PIECE_LIMIT);
    expect(groups.length).toBeLessThanOrEqual(5);
  });

  it('leaves a caption that is alone over the limit on its own', () => {
    expect(groupCaptions(['აა', 'ბ'.repeat(12), 'გგ'], 10)).toEqual([['აა'], ['ბ'.repeat(12)], ['გგ']]);
  });
});

describe('captionStarts', () => {
  it('puts each start in the pause between the captions, not in a shorter pause inside one', () => {
    // Caption 1: 2 s with a 0.15 s comma pause inside; 0.5 s pause; caption 2: 3 s; 0.4 s pause; caption 3: 1 s.
    const wav = wavOf([-0.2, 0.9, -0.15, 0.95, -0.5, 3, -0.4, 1, -0.3]);
    const starts = captionStarts(wav, ['ა'.repeat(20), 'ბ'.repeat(30), 'გ'.repeat(10)], 7.4);
    expect(starts[0]).toBe(0);
    expect(starts[1]).toBeCloseTo(2.45, 1);
    expect(starts[2]).toBeCloseTo(5.9, 1);
  });

  it('finds the pause after a very short caption, which takes longer to say than its characters suggest', () => {
    // "1." is spoken for 0.6 s, a 0.4 s pause, then 4 s of speech.
    const starts = captionStarts(wavOf([0.6, -0.4, 4]), ['1.', 'ა'.repeat(47)], 5);
    expect(starts[1]).toBeCloseTo(0.8, 1);
  });

  it('keeps the starts in order when several captions are close to one pause', () => {
    const starts = captionStarts(wavOf([0.5, -0.3, 0.6]), ['1.', '2.', '3.', '4.'], 1.4);
    for (let i = 1; i < starts.length; i++) expect(starts[i]).toBeGreaterThan(starts[i - 1]);
    expect(starts[3]).toBeLessThan(1.4);
  });

  it('goes by the share of characters when there is no pause, and for audio without sound', () => {
    expect(captionStarts(wavOf([4]), ['აბგ', 'დევ'], 4)[1]).toBeCloseTo(2, 1);
    expect(captionStarts(wavOf([-4]), ['ა', 'ბბბ'], 4)).toEqual([0, 1]);
  });
});

describe('speakSlide', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'caption-speech-'));
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  let files = 0;
  const run = (captions: string[], language: 'ka' | 'en', voice?: 'Kore') =>
    speakSlide(captions, { language, voice, report: {}, nextFile: () => path.join(dir, `${files++}.wav`) });
  /** Writes speech at the platform pace (713 characters a minute), or `seconds` when given. */
  const speaks = (seconds?: number) => async (text: string, _language: string, file: string) => fs.writeFileSync(file, wavOf([seconds ?? (text.length / 713) * 60]));
  const texts = () => narrate.mock.calls.map((c) => c[0]);
  const captions = ['პირველი წინადადება გაკვეთილიდან.', 'მეორე წინადადება გაკვეთილიდან.', 'მესამე წინადადება გაკვეთილიდან.'];

  beforeEach(() => {
    narrate.mockReset();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('speaks the Georgian captions of a slide in one request, with a start for each', async () => {
    narrate.mockImplementation(speaks());
    const blocks = await run(captions, 'ka');
    expect(texts()).toEqual([captions.join(' ')]);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].captions).toEqual(captions);
    expect(blocks[0].starts).toHaveLength(3);
    expect(blocks[0].starts[1]).toBeGreaterThan(0);
    expect(blocks[0].starts[2]).toBeGreaterThan(blocks[0].starts[1]);
    expect(blocks[0].seconds).toBeGreaterThan(blocks[0].starts[2]);
  });

  it('batches another language only when a Gemini voice was picked; Azure keeps one request per caption', async () => {
    narrate.mockImplementation(speaks());
    await run(['One.', 'Two.'], 'en');
    expect(texts()).toEqual(['One.', 'Two.']);
    expect(narrate.mock.calls[0][4]).toBeUndefined();
    narrate.mockClear();
    await run(['One.', 'Two.'], 'en', 'Kore');
    expect(texts()).toEqual(['One. Two.']);
    expect(narrate.mock.calls[0][4]).toEqual({ voice: 'Kore', blockKey: 'default' });
  });

  it('speaks the captions one by one when the models fail on the longer text or stop early', async () => {
    narrate.mockImplementation(async (text: string, language: string, file: string) => {
      if (text.includes(captions[1]) && text !== captions[1]) throw new GeminiTtsError('Gemini TTS failed after 5 attempts (HTTP 500).', 503);
      return speaks()(text, language, file);
    });
    expect((await run(captions, 'ka')).map((b) => b.captions)).toEqual(captions.map((c) => [c]));

    narrate.mockReset();
    narrate.mockImplementation(async (text: string, language: string, file: string) => speaks(text === captions.join(' ') ? (text.length / 713) * 60 * 0.6 : undefined)(text, language, file));
    expect((await run(captions, 'ka')).map((b) => b.captions)).toEqual(captions.map((c) => [c]));
  });

  it('a used-up daily quota ends the slide with its message, without a request per caption', async () => {
    narrate.mockRejectedValue(new GeminiTtsError('Gemini TTS daily quota is used up (100 requests a day for gemini-2.5-flash-tts; one request = one narration line).', 429));
    await expect(run(captions, 'ka')).rejects.toMatchObject({ status: 429, message: expect.stringMatching(/daily quota is used up/) });
    expect(narrate).toHaveBeenCalledTimes(1);
  });
});
