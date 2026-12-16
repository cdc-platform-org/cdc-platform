// Run: node --test scripts/tutorial-agent/test/agent.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pickAuthMode } from '../lib/auth.mjs';
import { parseEnv } from '../lib/env.mjs';
import { frameList, retime } from '../lib/ffmpeg.mjs';
import { loadTool, staleSelectors } from '../lib/repo.mjs';
import { buildStoryboard, validateSteps } from '../lib/storyboard.mjs';
import { buildSrt, srtTime } from '../lib/subtitles.mjs';

const agentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(agentDir, '../..');

test('qr-generator: storyboard fits the brief and its selectors exist in the source', async () => {
  const tool = loadTool(repoRoot, agentDir, 'qr-generator');
  const board = await buildStoryboard(tool, { env: () => assert.fail('a configured tool must not read provider settings') });
  assert.ok(board.steps.length >= 4 && board.steps.length <= 6);
  assert.ok(board.estimatedSeconds >= 30 && board.estimatedSeconds <= 50, String(board.estimatedSeconds));
  assert.deepEqual(staleSelectors(board.steps, tool.sources.map((s) => s.text).join('\n')), []);
});

test('storyboard rejects off-site navigation and unknown actions', () => {
  for (const url of ['https://evil.example', '//evil.example', '/\\evil.example']) {
    assert.throws(() => validateSteps([{ narration: 'x', actions: [{ type: 'navigate', url }] }]), /relative path/);
  }
  assert.throws(() => validateSteps([{ narration: 'x', actions: [{ type: 'evaluate', selector: 'body' }] }]), /unknown action/);
  assert.throws(() => loadTool(repoRoot, agentDir, '../secrets'), /Invalid tool slug/);
});

test('demo auth is refused for a non-local site', () => {
  assert.equal(pickAuthMode({ baseUrl: 'http://localhost:3000' }), 'demo');
  assert.equal(pickAuthMode({ baseUrl: 'https://www.cdc.org.ge' }), 'none');
  assert.throws(() => pickAuthMode({ requested: 'demo', baseUrl: 'https://www.cdc.org.ge' }), /local/);
});

test('auth mistakes stop the run before any speech is generated', () => {
  assert.throws(() => pickAuthMode({ requested: 'Demo', baseUrl: 'http://localhost:3000' }), /Unknown/);
  assert.throws(() => pickAuthMode({ requested: 'token', baseUrl: 'http://localhost:3000' }), /needs/);
});

test('subtitles cover each clip and stay in order', () => {
  assert.equal(srtTime(3661.5), '01:01:01,500');
  const srt = buildSrt([{ text: 'One two three. '.repeat(10), at: 1, duration: 6 }], '9:16');
  const times = [...srt.matchAll(/(\S+) --> (\S+)/g)];
  assert.ok(times.length > 1);
  assert.equal(times[0][1], '00:00:01,000');
  assert.equal(times.at(-1)[2], '00:00:07,000');
});

test('retime closes dead air and keeps short steps as recorded', () => {
  const out = retime({ frames: [{ at: 0 }, { at: 11 }], starts: [1, 21], total: 24, durations: [4, 2] }, 1);
  assert.deepEqual(out.starts, [1, 6]);
  assert.equal(out.total, 9);
  assert.equal(out.frames[1].at, 3.5);
});

test('frame list keeps each frame until the next one', () => {
  assert.match(frameList([{ file: 'a.jpg', at: 0 }, { file: 'b.jpg', at: 1.5 }], 4), /a\.jpg'\nduration 1\.500\nfile 'b\.jpg'\nduration 2\.500/);
});

test('env parsing handles quotes and trailing comments', () => {
  assert.deepEqual(parseEnv('A_KEY="v # not a comment"\nB_REGION=westeurope   # note\n# C=1'), { A_KEY: 'v # not a comment', B_REGION: 'westeurope' });
});

// ---- nine languages (lib/languages.mjs) ----
import { readFileSync as readBackendFile } from 'node:fs';
import { LANGUAGES, localizeSteps, parseLanguages, uiLocaleFor } from '../lib/languages.mjs';
import { buildSsml, pickProvider } from '../lib/tts.mjs';
import { GEMINI_VOICES, DEFAULT_GEMINI_VOICE, GEMINI_TTS_MODEL, pcmToWav, stylePrompt } from '../lib/geminiTts.mjs';

test('the agent voices and pacing equal the backend speechVoices.ts', () => {
  const source = readBackendFile(new URL('../../../Backend/src/services/ai/speechVoices.ts', import.meta.url), 'utf8');
  for (const [code, v] of Object.entries(LANGUAGES)) {
    const line = source.split('\n').find((l) => l.trim().startsWith(`${code}:`));
    assert.ok(line, `${code} missing in speechVoices.ts`);
    assert.ok(line.includes(`voice: '${v.voice}'`), `${code} voice differs`);
    assert.ok(line.includes(`locale: '${v.locale}'`), `${code} locale differs`);
    assert.ok(line.includes(`speed: ${v.rate}`), `${code} speed differs`);
    assert.ok(line.includes(`pitch: '${v.pitch}'`), `${code} pitch differs`);
    assert.ok(line.includes(`sentencePauseMs: ${v.pauseMs}`), `${code} pause differs`);
    if (v.fallbackVoice) assert.ok(line.includes(`fallbackVoice: '${v.fallbackVoice}'`), `${code} fallback differs`);
  }
});

test('--lang accepts codes, lists and all, and rejects unknown ones', () => {
  assert.deepEqual(parseLanguages('ka,en,ka'), ['ka', 'en']);
  assert.equal(parseLanguages('all').length, 9);
  assert.throws(() => parseLanguages('ka,xx'), /--lang must be/);
});

test('Azure SSML carries the language, pacing and sentence pauses; text is escaped', () => {
  const ssml = buildSsml({ text: 'Hello & welcome. Click <here>!', voice: 'en-US-AvaMultilingualNeural', locale: 'en-US', rate: 0.95, pitch: '-2%', pauseMs: 380 });
  assert.match(ssml, /xml:lang="en-US"/);
  assert.match(ssml, /rate="-5%" pitch="-2%"/);
  assert.match(ssml, /Hello &amp; welcome\.<break time="380ms"\/>Click &lt;here&gt;!/);
});

test('auto voice never falls back to a worse engine silently', () => {
  assert.equal(pickProvider({ AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' }), 'azure');
  assert.throws(() => pickProvider({}), /No Azure Speech credentials/);
  assert.equal(pickProvider({}, 'silent'), 'silent');
});

test('Georgian narrates with Gemini TTS, every other language with Azure (credits)', () => {
  const both = { AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope', GEMINI_API_KEY: 'g' };
  assert.equal(pickProvider(both, 'auto', 'ka'), 'gemini');
  for (const code of ['en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az']) assert.equal(pickProvider(both, 'auto', code), 'azure');
  assert.throws(() => pickProvider({ AZURE_SPEECH_KEY: 'k', AZURE_SPEECH_REGION: 'westeurope' }, 'auto', 'ka'), /GEMINI_API_KEY/);
  assert.equal(pickProvider({}, 'azure', 'ka'), 'azure'); // an explicit --tts always wins
  assert.throws(() => pickProvider({}, 'gemini', 'en'), /GEMINI_API_KEY/);
});

test('the agent Gemini voices, model and Georgian style equal the backend geminiTtsVoices.ts', () => {
  const source = readBackendFile(new URL('../../../Backend/src/services/ai/geminiTtsVoices.ts', import.meta.url), 'utf8');
  assert.ok(source.includes(`GEMINI_TTS_MODEL = '${GEMINI_TTS_MODEL}'`));
  assert.ok(source.includes(`NARRATION_VOICE_IDS = [${GEMINI_VOICES.map((v) => `'${v}'`).join(', ')}]`));
  assert.ok(source.includes(`DEFAULT_NARRATION_VOICE: NarrationVoiceId = '${DEFAULT_GEMINI_VOICE}'`));
  assert.ok(source.includes(stylePrompt('ka').slice(0, 40)) && source.includes(stylePrompt('en').slice(0, 40)));
});

test('Gemini PCM becomes a valid 24 kHz mono WAV', () => {
  const wav = pcmToWav(Buffer.alloc(480));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(40), 480);
  assert.equal(wav.length, 44 + 480);
});

test('the recording UI locale and navigate paths follow the tool config', () => {
  assert.equal(uiLocaleFor({ uiLocales: ['en'] }, 'ka'), 'en');
  assert.equal(uiLocaleFor({ uiLocales: ['en', 'ka'] }, 'ka'), 'ka');
  const steps = [{ id: 1, narration: 'x', actions: [{ type: 'navigate', url: '/en/tools/qr-generator' }, { type: 'highlight', selector: 'h1' }] }];
  assert.equal(localizeSteps(steps, 'ka')[0].actions[0].url, '/ka/tools/qr-generator');
});

test('Gemini TTS: a 429 is retried with backoff (Retry-After wins) and then succeeds', async () => {
  const { geminiClip, backoffMs } = await import('../lib/geminiTts.mjs');
  const { mkdtempSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  assert.equal(backoffMs(1), 5000);
  assert.equal(backoffMs(3), 20_000);
  assert.equal(backoffMs(9), 60_000);
  assert.equal(backoffMs(1, '7'), 7000);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'tts-')), 'a.wav');
  const audio = Buffer.from([1, 0, 2, 0]).toString('base64');
  const replies = [
    { ok: false, status: 429, headers: { get: () => '3' } },
    { ok: false, status: 429, headers: { get: () => null } },
    { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { data: audio } }] } }] }) },
  ];
  const waits = [];
  await geminiClip({ GEMINI_API_KEY: 'test' }, { langCode: 'ka', voice: 'Aoede', text: 'x', file }, { fetchImpl: async () => replies.shift(), sleep: async (ms) => { waits.push(ms); } });
  assert.ok(existsSync(file));
  assert.ok(waits.includes(3000) && waits.includes(10_000), waits.join(','));
});

test('Gemini TTS: a bad key is not retried, a permanent 429 gives up', async () => {
  const { geminiClip } = await import('../lib/geminiTts.mjs');
  let calls = 0;
  const sleep = async () => {};
  await assert.rejects(geminiClip({ GEMINI_API_KEY: 'k' }, { langCode: 'ka', voice: 'Aoede', text: 'x', file: 'x.wav' }, { fetchImpl: async () => { calls++; return { ok: false, status: 403, headers: { get: () => null } }; }, sleep }), /request failed/);
  assert.equal(calls, 1);
  calls = 0;
  await assert.rejects(geminiClip({ GEMINI_API_KEY: 'k' }, { langCode: 'ka', voice: 'Aoede', text: 'x', file: 'x.wav' }, { fetchImpl: async () => { calls++; return { ok: false, status: 429, headers: { get: () => null } }; }, sleep }), /failed after retries \(HTTP 429\)/);
  assert.equal(calls, 6);
});
