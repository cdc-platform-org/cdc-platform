// Model calls of the tutorial agent: the translate/storyboard text model (lib/llm.mjs) and the Georgian Gemini TTS fallback
// (lib/geminiTts.mjs). No network: every reply is a fake. Run: node --test scripts/tutorial-agent/test/models.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { askModelForJson, GEMINI_TEXT_MODELS } from '../lib/llm.mjs';
import { geminiClip, GEMINI_TTS_MODEL, GEMINI_TTS_FALLBACK_MODEL } from '../lib/geminiTts.mjs';

const backend = (file) => readFileSync(new URL(`../../../Backend/src/${file}`, import.meta.url), 'utf8');
const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
const geminiText = (text) => reply(200, { candidates: [{ content: { parts: [{ text }] } }] });
const audio = reply(200, { candidates: [{ content: { parts: [{ inlineData: { data: Buffer.from([1, 0, 2, 0]).toString('base64') } }] } }] });
const wavFile = () => path.join(mkdtempSync(path.join(tmpdir(), 'tts-')), 'a.wav');
const modelOf = (url) => /models\/([^:]+):/.exec(url)?.[1];

test('the agent text models are the backend Gemini order; no retired gemini-2.5-flash', () => {
  const source = backend('utils/geminiModels.ts');
  assert.ok(source.includes(`GEMINI_MODEL_FALLBACK_SEQUENCE = [${GEMINI_TEXT_MODELS.map((m) => `'${m}'`).join(', ')}] as const`), 'keep lib/llm.mjs equal to Backend/src/utils/geminiModels.ts');
  assert.ok(!GEMINI_TEXT_MODELS.includes('gemini-2.5-flash'));
});

test('the agent TTS fallback model equals the backend one', () => {
  const source = backend('services/ai/geminiTtsVoices.ts');
  assert.ok(source.includes(`DEFAULT_GEMINI_TTS_FALLBACK_MODEL = '${GEMINI_TTS_FALLBACK_MODEL}'`));
  assert.notEqual(GEMINI_TTS_FALLBACK_MODEL, GEMINI_TTS_MODEL);
});

test('translate: a 404 model is skipped for the next one in the backend order', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    return urls.length === 1 ? reply(404, { error: { message: 'This model is no longer available to new users.' } }) : geminiText('{"narration":["a"]}');
  };
  const answer = await askModelForJson({ GEMINI_API_KEY: 'k' }, 'p', { step: 'translate ka', fetchImpl });
  assert.deepEqual(answer, { narration: ['a'] });
  assert.deepEqual(urls.map(modelOf), GEMINI_TEXT_MODELS);
});

test('translate: when every model fails, the error names the step, the model and the provider reason (never the key)', async () => {
  const fetchImpl = async () => reply(404, { error: { message: 'This model models/x is no longer available.' } });
  await assert.rejects(askModelForJson({ GEMINI_API_KEY: 'secret-key' }, 'p', { step: 'translate de', fetchImpl }), (err) => {
    assert.match(err.message, /step: translate de, gemini gemini-3\.5-flash-lite, HTTP 404: This model models\/x is no longer available\./);
    assert.ok(!err.message.includes('secret-key'));
    return true;
  });
});

test('translate: a bad key (403) is not retried on another model; Azure errors name the deployment', async () => {
  let calls = 0;
  await assert.rejects(askModelForJson({ GEMINI_API_KEY: 'k' }, 'p', { step: 'translate ka', fetchImpl: async () => { calls++; return reply(403, { error: { message: 'API key not valid.' } }); } }), /HTTP 403: API key not valid/);
  assert.equal(calls, 1);
  const azure = { AZURE_OPENAI_API_KEY: 'k', AZURE_OPENAI_ENDPOINT: 'https://x.openai.azure.com/', AZURE_OPENAI_DEPLOYMENT_NAME: 'gpt-x' };
  await assert.rejects(askModelForJson(azure, 'p', { step: 'translate fr', fetchImpl: async () => reply(404, { error: { message: 'The API deployment for this resource does not exist.' } }) }), /step: translate fr, azure-openai gpt-x, HTTP 404: The API deployment/);
});

test('Gemini TTS: two failed Pro tries (500, no audio) move the line to Flash, waits 2 s then 5 s', async () => {
  const models = [];
  const waits = [];
  const replies = [reply(500, { error: { message: 'Internal error encountered.' } }), reply(200, { candidates: [{ finishReason: 'OTHER', content: { parts: [] } }] }), audio];
  const logs = [];
  const file = wavFile();
  const spoke = await geminiClip({ GEMINI_API_KEY: 'k' }, { langCode: 'ka', voice: 'Aoede', text: 'x', file }, {
    fetchImpl: async (url) => { models.push(modelOf(url)); return replies.shift(); },
    sleep: async (ms) => { if (ms >= 2000) waits.push(ms); },
    log: (m) => logs.push(m),
  });
  assert.equal(spoke, GEMINI_TTS_FALLBACK_MODEL);
  assert.deepEqual(models, [GEMINI_TTS_MODEL, GEMINI_TTS_MODEL, GEMINI_TTS_FALLBACK_MODEL]);
  assert.deepEqual(waits, [2000, 5000]);
  assert.ok(existsSync(file));
  assert.match(logs.join('\n'), /no audio \(finishReason OTHER\).*spoken by gemini-2\.5-flash-preview-tts/);
});

test('Gemini TTS: a 404 on Pro goes to Flash at once; when both keep failing the error names both models', async () => {
  const models = [];
  const sleep = async () => {};
  const replies = [reply(404, { error: { message: 'not found' } }), audio];
  await geminiClip({ GEMINI_API_KEY: 'k' }, { langCode: 'ka', voice: 'Aoede', text: 'x', file: wavFile() }, { fetchImpl: async (url) => { models.push(modelOf(url)); return replies.shift(); }, sleep });
  assert.deepEqual(models, [GEMINI_TTS_MODEL, GEMINI_TTS_FALLBACK_MODEL]);

  let calls = 0;
  await assert.rejects(geminiClip({ GEMINI_API_KEY: 'k' }, { langCode: 'ka', voice: 'Aoede', text: 'x', file: wavFile() }, { fetchImpl: async () => { calls++; return reply(503, { error: { message: 'The model is overloaded.' } }); }, sleep }),
    /failed after retries \(HTTP 503: The model is overloaded\.\) — models tried: gemini-2\.5-pro-preview-tts → gemini-2\.5-flash-preview-tts/);
  assert.equal(calls, 5);
});
