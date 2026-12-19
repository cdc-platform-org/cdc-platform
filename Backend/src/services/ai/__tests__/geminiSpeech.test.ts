// Georgian speech outside the lesson videos (read-aloud, live avatar, books, Media Studio): long text is split at sentence ends, each piece
// goes through the cached Gemini call, the pieces become one WAV, and ffmpeg makes the format the caller needs. Gemini itself is mocked;
// ffmpeg is the real bundled binary.
const synth = jest.fn();
jest.mock('../geminiTtsService', () => {
  const actual = jest.requireActual('../geminiTtsService');
  return { ...actual, isGeminiTtsConfigured: () => true, synthesizeGeminiSpeech: (p: unknown) => synth(p) };
});

import { pcmToWav } from '../geminiTtsService';
import { GEMINI_PIECE_LIMIT, geminiSpeechWav, joinWavs, splitForGemini, transcodeWav } from '../geminiSpeech';
import { GEMINI_TTS_LIVE_MODEL } from '../geminiTtsVoices';

const tone = (ms: number, rate = 24000) => {
  const pcm = Buffer.alloc(Math.round((rate * ms) / 1000) * 2);
  for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin(i / 8)), i * 2);
  return pcmToWav(pcm, rate);
};

beforeEach(() => synth.mockReset());

describe('splitForGemini', () => {
  it('keeps short text whole and cuts long text at sentence ends under the limit', () => {
    expect(splitForGemini('ერთი წინადადება.', 100)).toEqual(['ერთი წინადადება.']);
    const text = Array.from({ length: 30 }, (_, i) => `წინადადება ნომერი ${'ა'.repeat(40)} ${i}.`).join(' ');
    const parts = splitForGemini(text, 400);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.length <= 400 && p.trim().endsWith('.'))).toBe(true);
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' '));
  });

  it('cuts a sentence with no end mark at a space', () => {
    const parts = splitForGemini(`${'ბ'.repeat(30)} `.repeat(40), 200);
    expect(parts.every((p) => p.length <= 200)).toBe(true);
  });

  it('keeps end marks that have no words in front of them (a leading "…", a lone ". ") on long text', () => {
    const body = Array.from({ length: 12 }, (_, i) => `წინადადება ${'ა'.repeat(30)} ${i}.`).join(' . ');
    const text = `…${body} !`;
    const parts = splitForGemini(text, 200);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0].startsWith('…')).toBe(true);
    // Every character survives: the pieces read back as the whole text.
    expect(parts.join(' ').replace(/\s+/g, ' ')).toBe(text.replace(/\s+/g, ' ').trim());
  });

  it('keeps a text of GEMINI_PIECE_LIMIT characters in one piece (Media Studio caps Georgian there: one Gemini call per request)', () => {
    const text = Array.from({ length: 200 }, (_, i) => `სიტყვა${i}.`).join(' ').slice(0, GEMINI_PIECE_LIMIT);
    expect(text.length).toBe(GEMINI_PIECE_LIMIT);
    expect(splitForGemini(text)).toHaveLength(1);
    expect(splitForGemini(`${text} ა`).length).toBeGreaterThan(1);
  });

  it('never makes a piece of end marks alone (it would be a paid call with nothing to say)', () => {
    // 1451 characters: the trailing ". ." lands past the limit, and its second "." would otherwise be a piece of its own.
    const parts = splitForGemini(`${'ა'.repeat(1448)}. .`);
    expect(parts).toEqual([`${'ა'.repeat(1448)}.`]);
  });
});

describe('joinWavs', () => {
  it('joins pieces of the same format into one valid WAV', () => {
    const one = joinWavs([tone(100), tone(200)]);
    expect(one.toString('ascii', 0, 4)).toBe('RIFF');
    expect(one.readUInt32LE(24)).toBe(24000);
    expect(one.readUInt32LE(40)).toBe(2 * 24000 * 0.3);
  });

  it('refuses pieces in different formats instead of producing noise', () => {
    expect(() => joinWavs([tone(100, 24000), tone(100, 16000)])).toThrow(/different audio formats/);
  });
});

describe('geminiSpeechWav', () => {
  it('sends each piece to the cached Gemini call with the model and voice, in order', async () => {
    synth.mockImplementation(async () => ({ wav: tone(100), cached: false }));
    const text = Array.from({ length: 40 }, () => `${'ა'.repeat(60)}.`).join(' ');
    const deadlineAt = Date.now() + 60_000;
    const wav = await geminiSpeechWav({ text, voice: 'Aoede', blockKey: 'read-aloud', model: GEMINI_TTS_LIVE_MODEL, deadlineAt });
    expect(synth.mock.calls.length).toBeGreaterThan(1);
    for (const [p] of synth.mock.calls) expect(p).toMatchObject({ voice: 'Aoede', language: 'ka', blockKey: 'read-aloud', model: GEMINI_TTS_LIVE_MODEL, deadlineAt });
    expect(wav.readUInt32LE(40)).toBe(synth.mock.calls.length * 2 * 2400);
  });
});

describe('transcodeWav (real ffmpeg)', () => {
  it('makes 16 kHz raw PCM for the avatar, with tempo', async () => {
    const pcm = await transcodeWav(tone(1000), { to: 'pcm16k' });
    expect(Math.abs(pcm.length - 32000)).toBeLessThan(400);
    const slow = await transcodeWav(tone(1000), { to: 'pcm16k', tempo: 0.8 });
    expect(slow.length).toBeGreaterThan(pcm.length * 1.15);
  }, 30000);

  it('makes an MP3', async () => {
    const mp3 = await transcodeWav(tone(500), { to: 'mp3' });
    expect(mp3.toString('ascii', 0, 3) === 'ID3' || (mp3[0] === 0xff && (mp3[1] & 0xe0) === 0xe0)).toBe(true);
  }, 30000);

  it('refuses a tempo outside 0.5-2', async () => {
    await expect(transcodeWav(tone(100), { to: 'mp3', tempo: 3 })).rejects.toThrow(/tempo/);
  });
});
