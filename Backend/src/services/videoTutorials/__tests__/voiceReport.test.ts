// The narration voice report: a silent downgrade (Edge instead of Azure, or Azure's sibling voice) must be visible to the admin.
import fs from 'fs';
import os from 'os';
import path from 'path';
const synth = jest.fn();
let azure = true;
let gemini = false;
const geminiSpeak = jest.fn();
jest.mock('../../ai/geminiTtsService', () => ({ isGeminiTtsConfigured: () => gemini, synthesizeGeminiSpeech: (p: unknown) => geminiSpeak(p) }));
jest.mock('../../ai/azureSpeechService', () => ({ isTtsConfigured: () => azure, synthesizeSpeech: (p: unknown) => synth(p) }));
jest.mock('msedge-tts', () => {
  const stream = (async function* () { yield Buffer.from('edge'); })();
  return { OUTPUT_FORMAT: { AUDIO_24KHZ_96KBITRATE_MONO_MP3: 'x' }, MsEdgeTTS: class { setMetadata() { return Promise.resolve(); } toStream() { return { audioStream: stream }; } close() {} } };
});
import { NARRATION, VoiceReport, defaultEngineFor, isEdgeFallbackAllowed, synthesizeNarration } from '../../learning/lessonNarration';
import { NARRATION_VOICES, SITE_LOCALES } from '../../ai/speechVoices';
import { AZURE_TTS_OUTPUT_FORMAT } from '../../ai/speechSsml';

const out = path.join(os.tmpdir(), `voice-report-${process.pid}.mp3`);
afterAll(() => fs.rmSync(out, { force: true }));

describe('synthesizeNarration voice report', () => {
  beforeEach(() => { synth.mockReset(); geminiSpeak.mockReset(); azure = true; gemini = false; });

  it('reports the flagship Azure voice when it spoke', async () => {
    synth.mockImplementation(async (p: { onVoice: (v: string) => void; voiceShortName: string }) => { p.onVoice(p.voiceShortName); return Buffer.from('a'); });
    const report: { current?: VoiceReport } = {};
    expect(await synthesizeNarration('Hello.', 'de', out, report)).toBe('azure');
    expect(report.current).toEqual({ engine: 'azure', voice: NARRATION.de.voice, fallbackVoice: false });
  });

  it('speaks Georgian with Gemini by default and every other language with Azure (credits)', async () => {
    gemini = true;
    geminiSpeak.mockResolvedValue({ wav: Buffer.from('wav'), cached: false });
    synth.mockImplementation(async (p: { onVoice: (v: string) => void; voiceShortName: string }) => { p.onVoice(p.voiceShortName); return Buffer.from('a'); });
    const report: { current?: VoiceReport } = {};
    expect(await synthesizeNarration('გამარჯობა.', 'ka', out, report)).toBe('gemini');
    expect(report.current).toEqual({ engine: 'gemini', voice: 'Aoede', fallbackVoice: false });
    expect(geminiSpeak).toHaveBeenCalledWith(expect.objectContaining({ voice: 'Aoede', language: 'ka' }));
    for (const lang of ['en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const) expect(await synthesizeNarration('Hello.', lang, out)).toBe('azure');
    expect(geminiSpeak).toHaveBeenCalledTimes(1);
  });

  it('keeps Georgian on Azure when no Gemini key is set, and an explicit voice always wins', async () => {
    synth.mockImplementation(async (p: { onVoice: (v: string) => void; voiceShortName: string }) => { p.onVoice(p.voiceShortName); return Buffer.from('a'); });
    expect(defaultEngineFor('ka')).toBe('azure');
    expect(await synthesizeNarration('გამარჯობა.', 'ka', out)).toBe('azure');
    gemini = true;
    geminiSpeak.mockResolvedValue({ wav: Buffer.from('wav'), cached: true });
    expect(await synthesizeNarration('Hello.', 'en', out, undefined, { voice: 'Kore', blockKey: 'slide0' })).toBe('gemini');
    expect(geminiSpeak).toHaveBeenCalledWith(expect.objectContaining({ voice: 'Kore' }));
  });

  it('flags the sibling voice and keeps the flag for the rest of the video', async () => {
    synth.mockImplementationOnce(async (p: { onVoice: (v: string) => void; fallbackVoiceShortName: string }) => { p.onVoice(p.fallbackVoiceShortName); return Buffer.from('a'); });
    synth.mockImplementationOnce(async (p: { onVoice: (v: string) => void; voiceShortName: string }) => { p.onVoice(p.voiceShortName); return Buffer.from('a'); });
    const report: { current?: VoiceReport } = {};
    await synthesizeNarration('One.', 'fr', out, report);
    await synthesizeNarration('Two.', 'fr', out, report);
    expect(report.current).toMatchObject({ engine: 'azure', fallbackVoice: true, voice: NARRATION.fr.voice });
  });

  it('blocks the Edge fallback in production unless allowed on purpose', async () => {
    azure = false;
    const env = { ...process.env };
    process.env.NODE_ENV = 'production';
    delete process.env.TTS_ALLOW_EDGE_FALLBACK;
    try {
      expect(isEdgeFallbackAllowed()).toBe(false);
      await expect(synthesizeNarration('Hello.', 'ka', out)).rejects.toThrow(/Azure Speech is not configured/);
      process.env.TTS_ALLOW_EDGE_FALLBACK = 'true';
      expect(isEdgeFallbackAllowed()).toBe(true);
    } finally {
      process.env.NODE_ENV = env.NODE_ENV;
      if (env.TTS_ALLOW_EDGE_FALLBACK === undefined) delete process.env.TTS_ALLOW_EDGE_FALLBACK; else process.env.TTS_ALLOW_EDGE_FALLBACK = env.TTS_ALLOW_EDGE_FALLBACK;
    }
  });

  it('reports Edge when Azure is not configured', async () => {
    azure = false;
    const report: { current?: VoiceReport } = {};
    expect(await synthesizeNarration('Hello.', 'en', out, report)).toBe('edge');
    expect(report.current).toMatchObject({ engine: 'edge', fallbackVoice: false });
  });
});

describe('voice map', () => {
  it('has a neural voice in the right locale for each of the nine languages, rendered at 48 kHz', () => {
    expect(SITE_LOCALES).toHaveLength(9);
    for (const code of SITE_LOCALES) {
      const v = NARRATION_VOICES[code];
      expect(v.voice.startsWith(v.locale)).toBe(true);
      expect(v.voice.endsWith('Neural')).toBe(true);
      if (v.fallbackVoice) expect(v.fallbackVoice.startsWith(v.locale)).toBe(true);
    }
    expect(AZURE_TTS_OUTPUT_FORMAT).toBe('audio-48khz-192kbitrate-mono-mp3');
  });
});
