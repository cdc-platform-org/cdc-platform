// Run: node --test src/components/admin/videoTutorials/__tests__/voiceEngineLabels.test.ts (Node >= 22.18 strips TS types).
// The admin voice badge: Georgian (Gemini TTS, voice Aoede, never Azure) must never read like the other languages (Azure Neural 48 kHz).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { TONE_CLS, shortModel, voiceEngineChips } from '../voiceEngineLabels.ts';
import type { VoiceStatus } from '../../../../services/adminVideoTutorialService';

const voices: VoiceStatus['voices'] = [
  { code: 'ka', voice: 'ka-GE-EkaNeural', fallbackVoice: null },
  { code: 'en', voice: 'en-US-AvaMultilingualNeural', fallbackVoice: null },
  { code: 'de', voice: 'de-DE-SeraphinaMultilingualNeural', fallbackVoice: null },
];
const gemini = { configured: true, model: 'gemini-2.5-pro-preview-tts', voice: 'Aoede', languages: ['ka'] };
const status: VoiceStatus = {
  azureConfigured: true,
  engine: 'azure',
  engines: { ka: 'gemini', en: 'azure', de: 'azure' },
  gemini,
  format: 'riff-48khz-16bit-mono-pcm',
  voices,
};

test('the Georgian chip names Gemini, its model and the Aoede voice, and nothing of Azure', () => {
  const [ka] = voiceEngineChips(status);
  assert.equal(ka.tone, 'gemini');
  assert.match(ka.text, /^ქართული \(ka\)/);
  assert.match(ka.text, /Gemini TTS 2\.5 Pro/);
  assert.match(ka.text, /Aoede/);
  assert.doesNotMatch(ka.text, /Azure|48 kHz/);
  assert.match(ka.title, /gemini-2\.5-pro-preview-tts/);
  assert.match(ka.title, /Azure-ზე გადართვა არასდროს ხდება/);
});

test('the other-languages chip says "except Georgian", names Azure Neural 48 kHz and never Gemini or Aoede', () => {
  const [, other] = voiceEngineChips(status);
  assert.equal(other.tone, 'ok');
  assert.match(other.text, /ქართულის გარდა/);
  assert.match(other.text, /Azure Neural 48 kHz/);
  assert.doesNotMatch(other.text, /Gemini|Aoede/);
  assert.match(other.title, /en: en-US-AvaMultilingualNeural/);
  assert.doesNotMatch(other.title, /ka:/);
});

test('the two healthy chips look different, not two identical green pills', () => {
  assert.notEqual(TONE_CLS.gemini, TONE_CLS.ok);
});

test('without a Gemini key Georgian is blocked and never offered Azure', () => {
  const [ka] = voiceEngineChips({ ...status, gemini: { ...gemini, configured: false } });
  assert.equal(ka.tone, 'bad');
  assert.match(ka.text, /GEMINI_API_KEY/);
  assert.doesNotMatch(ka.text, /Azure/);
});

test('an older backend without the gemini field still keeps Georgian apart', () => {
  const [ka, other] = voiceEngineChips({ ...status, gemini: undefined });
  assert.equal(ka.tone, 'gemini');
  assert.match(ka.text, /^ქართული \(ka\): Gemini TTS/);
  assert.doesNotMatch(other.title, /ka:/);
});

test('the Edge fallback and a missing Azure key apply to the other languages only', () => {
  const edge = voiceEngineChips({ ...status, azureConfigured: false, engine: 'edge' })[1];
  assert.equal(edge.tone, 'warn');
  assert.match(edge.text, /ქართულის გარდა.*Edge.*24 kHz/);
  const blocked = voiceEngineChips({ ...status, azureConfigured: false, engine: 'blocked' })[1];
  assert.equal(blocked.tone, 'bad');
  assert.match(blocked.text, /ქართულის გარდა.*Azure Speech/);
});

test('shortModel keeps badges short and passes unknown names through', () => {
  assert.equal(shortModel('gemini-2.5-pro-preview-tts'), '2.5 Pro');
  assert.equal(shortModel('gemini-2.5-flash-preview-tts'), '2.5 Flash');
  assert.equal(shortModel('custom-tts'), 'custom-tts');
});
