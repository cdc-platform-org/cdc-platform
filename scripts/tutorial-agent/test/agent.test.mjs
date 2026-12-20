// Run: node --test scripts/tutorial-agent/test/agent.test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { pickAuthMode, remoteDemoVerdict } from '../lib/auth.mjs';
import { apiPath, demoResponder, loadDemo } from '../lib/demoApi.mjs';
import { spokenText } from '../lib/pronunciation.mjs';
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
  // Infinity: the squeeze itself, without the 1.25x cap tested further down.
  const out = retime({ frames: [{ at: 0 }, { at: 11 }], starts: [1, 21], total: 24, durations: [4, 2] }, 1, Infinity);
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
import { readdirSync, readFileSync as readBackendFile } from 'node:fs';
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
  // Georgian is Gemini only: an explicit --tts azure/edge/windows is refused for it (silent = no voice at all, still allowed for dry runs).
  for (const other of ['azure', 'edge', 'windows']) assert.throws(() => pickProvider(both, other, 'ka'), /Georgian narration uses Gemini TTS only/);
  assert.equal(pickProvider({}, 'silent', 'ka'), 'silent');
  assert.equal(pickProvider(both, 'azure', 'en'), 'azure'); // other languages: an explicit --tts still wins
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

test('aia: four steps, Georgian lines for each, selectors in the source, a visitor start that signs in later', async () => {
  const tool = loadTool(repoRoot, agentDir, 'aia');
  const board = await buildStoryboard(tool, { env: () => assert.fail('a configured tool must not read provider settings') });
  assert.equal(board.steps.length, 4);
  assert.equal(tool.i18n.ka.length, board.steps.length);
  assert.ok(board.estimatedSeconds >= 25 && board.estimatedSeconds <= 60, String(board.estimatedSeconds));
  assert.deepEqual(staleSelectors(board.steps, tool.sources.map((s) => s.text).join('\n')), []);
  assert.equal(tool.demo.signedOut, true);
  assert.deepEqual(board.steps[1].actions[0], { type: 'signIn' });
  // Every page the tour opens after signing in has a canned answer in both recorded languages.
  for (const path of ['/personal-courses/demo-course', '/personal-courses/lessons/demo-lesson-1']) {
    for (const locale of ['ka', 'en']) assert.ok(demoResponder(tool.demo.api, locale)('GET', `/api${path}`), `${locale} ${path}`);
  }
  const ka = localizeSteps(board.steps, 'ka');
  assert.equal(ka[0].actions[0].url, '/ka/aia');
  assert.match(ka[0].actions.find((a) => a.type === 'fill').value, /[\u10D0-\u10FF]/);
});

test('demo answers: per locale, in order, the last one repeats; unknown calls fall through', () => {
  const { api } = loadDemo(agentDir, { api: [
    { method: 'post', path: '/x/chat', replies: { ka: [{ n: 1 }, { n: 2 }], '*': [{ n: 0 }] } },
  ] });
  const ka = demoResponder(api, 'ka');
  assert.deepEqual([1, 2, 3].map(() => ka('POST', '/api/x/chat').body.n), [1, 2, 2]);
  assert.equal(demoResponder(api, 'de')('POST', '/api/x/chat').body.n, 0);
  assert.equal(ka('GET', '/api/x/chat'), null);
  assert.equal(apiPath('/backend/api/personal-courses'), '/personal-courses');
});

test('demo config cannot name files outside tools/ or bad answers', () => {
  for (const api of ['../secrets.json', 'sub/x.json', 'x.txt']) assert.throws(() => loadDemo(agentDir, { api }), /file name/);
  assert.throws(() => loadDemo(agentDir, { api: [{ method: 'TRACE', path: '/x', replies: { en: [{}] } }] }), /method/);
  assert.throws(() => loadDemo(agentDir, { api: [{ path: 'x', replies: { en: [{}] } }] }), /path/);
  assert.throws(() => loadDemo(agentDir, { api: [{ path: '/x', replies: { en: [] } }] }), /replies/);
  assert.deepEqual(loadDemo(agentDir, {}), { signedOut: false, localStorage: {}, sessionStorage: {}, api: [] });
});

test('signIn needs no selector; fill keeps per-locale text and the UI locale picks it', () => {
  const [step] = validateSteps([{ narration: 'x', actions: [{ type: 'signIn' }, { type: 'fill', selector: '#g', value: 'goal', values: { ka: 'მიზანი', 'x/': 'no' } }] }]);
  assert.deepEqual(step.actions[0], { type: 'signIn' });
  assert.deepEqual(step.actions[1].values, { ka: 'მიზანი' });
  assert.equal(localizeSteps([step], 'ka')[0].actions[1].value, 'მიზანი');
  assert.equal(localizeSteps([step], 'en')[0].actions[1].value, 'goal');
});

test('the voice says the brand name, the subtitles keep AIA', async () => {
  assert.equal(spokenText('ჰკითხე AIA-ს ჩატში. AIA გიპასუხებს.', 'ka'), 'ჰკითხე აიას ჩატში. აია გიპასუხებს.');
  assert.equal(spokenText("This is AIA. Ask AIA's chat; AIA-powered.", 'en'), "This is Aya. Ask Aya's chat; Aya-powered.");
  assert.equal(spokenText('Frag AIA.', 'de'), 'Frag Aia.');
  assert.equal(spokenText('AIAX and the AI teacher stay as they are', 'en'), 'AIAX and the AI teacher stay as they are');
  assert.equal(spokenText('Use CNC here', 'en', { '*': { CNC: 'C N C' } }), 'Use C N C here');
  // The AIA tour: written narration (= subtitles) shows AIA, the spoken text never does.
  const tool = loadTool(repoRoot, agentDir, 'aia');
  const lines = { en: tool.steps.map((s) => s.narration), ka: tool.i18n.ka };
  for (const [lang, list] of Object.entries(lines)) {
    assert.ok(list.some((l) => l.includes('AIA')), lang);
    for (const line of list) assert.ok(!spokenText(line, lang, tool.pronounce).includes('AIA'), `${lang}: ${line}`);
  }
});

// ---- motion: cursor glide, slow scroll, playback speed (lib/motion.mjs, lib/ffmpeg.mjs retime) ----
import { glideDurationMs, glidePath, scrollDurationMs, scrollTarget, easeInOutCubic, typingPlan } from '../lib/motion.mjs';

test('cursor glide: longer trips take longer, within a calm 0.55-1.1 s', () => {
  const near = glideDurationMs({ x: 0, y: 0 }, { x: 40, y: 0 });
  const far = glideDurationMs({ x: 0, y: 0 }, { x: 1200, y: 600 });
  assert.equal(near, 550);
  assert.equal(far, 1100);
  const mid = glideDurationMs({ x: 0, y: 0 }, { x: 400, y: 0 });
  assert.ok(mid > near && mid < far, String(mid));
});

test('cursor glide: a gentle curve that starts after the start and ends exactly on the target', () => {
  const from = { x: 100, y: 100 };
  const to = { x: 700, y: 100 };
  const points = glidePath(from, to, 30);
  assert.equal(points.length, 30);
  assert.deepEqual(points.at(-1), to);
  assert.ok(points.some((p) => Math.abs(p.y - 100) > 5), 'the path bends a little');
  assert.ok(points.every((p) => Math.abs(p.y - 100) <= 80), 'the bend stays small');
  for (let i = 1; i < points.length; i += 1) assert.ok(points[i].x >= points[i - 1].x - 0.001, 'no going back');
  assert.deepEqual(glidePath(to, to, 5).at(-1), to);
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(1), 1);
  assert.equal(easeInOutCubic(0.5), 0.5);
});

test('slow scroll: duration grows with distance (0.7-2.2 s), target stays inside the page', () => {
  assert.equal(scrollDurationMs(0), 0);
  assert.equal(scrollDurationMs(50), 700);
  assert.equal(scrollDurationMs(5000), 2200);
  assert.ok(scrollDurationMs(800) > 700 && scrollDurationMs(800) < 2200);
  assert.equal(scrollDurationMs(800, 3000), 3000, 'an explicit ms wins');
  assert.equal(scrollTarget({ current: 0, delta: -300, max: 2000 }), 0);
  assert.equal(scrollTarget({ current: 1900, delta: 400, max: 2000 }), 2000);
  assert.equal(scrollTarget({ current: 100, delta: 400, max: 2000 }), 500);
});

test('storyboard: scroll needs a selector or a pixel distance; its ms is bounded', () => {
  const [step] = validateSteps([{ narration: 'x', actions: [
    { type: 'scroll', selector: '#faq' },
    { type: 'scroll', by: 600, ms: 99999 },
  ] }]);
  assert.deepEqual(step.actions[0], { type: 'scroll', selector: '#faq' });
  assert.deepEqual(step.actions[1], { type: 'scroll', by: 600, ms: 5000 });
  assert.throws(() => validateSteps([{ narration: 'x', actions: [{ type: 'scroll' }] }]), /scroll needs/);
  assert.throws(() => validateSteps([{ narration: 'x', actions: [{ type: 'scroll', by: 'lots' }] }]), /scroll needs/);
});

test('retime never plays a step more than 1.25x faster, so the cursor never looks rushed', () => {
  // Step 1 recorded 20 s against a 4 s voice: before this cap it was squeezed 4x.
  const out = retime({ frames: [{ at: 0 }], starts: [1, 21], total: 24, durations: [4, 2] }, 1);
  assert.equal(out.starts[1], 1 + 20 / 1.25);
});

test('typing: any text is typed in at most 24 keystroke chunks spread over ~1.6 s', () => {
  const short = typingPlan('hi');
  assert.deepEqual(short.chunks, ['h', 'i']);
  assert.equal(short.delayMs, 45);
  const text = 'ციფრული მარკეტინგი ჩემი მცირე ბიზნესისთვის';
  const long = typingPlan(text);
  assert.ok(long.chunks.length <= 24, String(long.chunks.length));
  assert.equal(long.chunks.join(''), text);
  assert.ok(long.delayMs * long.chunks.length <= 1700, String(long.delayMs));
  assert.equal(typingPlan('').chunks.length, 0);
});

test('remote demo: only with the flag and https; it lets reads through and blocks writes and trackers', () => {
  assert.throws(() => pickAuthMode({ requested: 'demo', baseUrl: 'https://www.cdc.org.ge' }), /remote-demo/);
  assert.throws(() => pickAuthMode({ requested: 'demo', baseUrl: 'http://www.cdc.org.ge', remoteDemo: true }), /https/);
  assert.equal(pickAuthMode({ requested: 'demo', baseUrl: 'https://www.cdc.org.ge', remoteDemo: true }), 'demo');
  assert.equal(pickAuthMode({ baseUrl: 'https://www.cdc.org.ge', remoteDemo: true }), 'none', 'auto never picks demo on a live site');
  assert.equal(remoteDemoVerdict('GET', 'https://www.cdc.org.ge/ka/aia'), 'continue');
  assert.equal(remoteDemoVerdict('GET', 'https://cdn.cdc.org.ge/img.png'), 'continue');
  assert.equal(remoteDemoVerdict('POST', 'https://www.cdc.org.ge/_vercel/insights/event'), 'abort');
  assert.equal(remoteDemoVerdict('POST', 'https://www.cdc.org.ge/ka/contact'), 'abort');
  assert.equal(remoteDemoVerdict('GET', 'https://www.googletagmanager.com/gtag/js?id=x'), 'abort');
  assert.equal(remoteDemoVerdict('GET', 'https://connect.facebook.net/en_US/fbevents.js'), 'abort');
});

test('the backend list of recorder storyboards equals tools/*.json (the recorder image ships these)', () => {
  const source = readBackendFile(new URL('../../../Backend/src/services/videoTutorials/agentStoryboards.ts', import.meta.url), 'utf8');
  const listed = [...source.matchAll(/\{ slug: '([a-z0-9-]+)', name: '([^']+)'/g)].map((m) => ({ slug: m[1], name: m[2] }));
  const files = readdirSync(new URL('../tools/', import.meta.url)).filter((f) => f.endsWith('.json') && !f.endsWith('.demo-api.json'));
  const configs = files.map((f) => ({ slug: f.replace(/\.json$/, ''), name: JSON.parse(readBackendFile(new URL(`../tools/${f}`, import.meta.url), 'utf8')).name }));
  assert.deepEqual(listed.sort((a, b) => a.slug.localeCompare(b.slug)), configs.sort((a, b) => a.slug.localeCompare(b.slug)));
});

test('the backend copy of the starting scripts equals tools/*.json (run sync-backend-defaults.mjs after editing a tool)', async () => {
  const { BACKEND_DEFAULTS_FILE, renderBackendDefaults } = await import('../sync-backend-defaults.mjs');
  assert.equal(readBackendFile(BACKEND_DEFAULTS_FILE, 'utf8').replace(/\r\n/g, '\n'), renderBackendDefaults(agentDir));
});

test('approved script: every requested language must have valid steps, checked before anything is voiced', async () => {
  const { readApproved } = await import('../lib/approved.mjs');
  const { mkdtempSync, writeFileSync: write } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(path.join(tmpdir(), 'approved-'));
  const file = (content) => { const f = path.join(dir, `${Math.random()}.json`); write(f, typeof content === 'string' ? content : JSON.stringify(content)); return f; };
  const steps = [{ narration: 'ეს არის AIA.', actions: [{ type: 'navigate', url: '/ka/aia' }] }];
  assert.deepEqual(readApproved(file({ scripts: { ka: steps } }), ['ka']), { ka: [{ id: 1, ...steps[0] }] });
  assert.throws(() => readApproved(file({ scripts: { ka: steps } }), ['ka', 'en']), /no en text/);
  assert.throws(() => readApproved(file({ scripts: { ka: [{ narration: 'x', actions: [{ type: 'navigate', url: 'https://evil.example' }] }] } }), ['ka']), /ka script is not valid: .*relative path/);
  assert.throws(() => readApproved(file('not json'), ['ka']), /could not be read/);
});

test('approved script: run.mjs plays the given words for a language with no written lines and no model configured', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync: write } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(path.join(tmpdir(), 'approved-run-'));
  const scriptFile = path.join(dir, 'approved.json');
  const de = [{ narration: 'Das ist AIA, genau so freigegeben.', actions: [{ type: 'navigate', url: '/en/aia' }] }];
  write(scriptFile, JSON.stringify({ scripts: { de } }));
  // No env file and no model keys: without the approved script, German would need a model (translate.mjs) and stop.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(AZURE_OPENAI|GEMINI)/.test(k)));
  const run = spawnSync(process.execPath, [path.join(agentDir, 'run.mjs'), '--tool', 'aia', '--lang', 'de', '--approved-script', scriptFile, '--dry-run', '--no-env-file', '--out-dir', dir], { encoding: 'utf8', env });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /1\. Das ist AIA, genau so freigegeben\./);
  const missing = spawnSync(process.execPath, [path.join(agentDir, 'run.mjs'), '--tool', 'aia', '--lang', 'de,ka', '--approved-script', scriptFile, '--dry-run', '--no-env-file', '--out-dir', dir], { encoding: 'utf8', env });
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /no ka text/);
});
