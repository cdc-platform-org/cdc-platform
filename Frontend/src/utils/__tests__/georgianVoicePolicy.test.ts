// Run: node --test src/utils/__tests__/georgianVoicePolicy.test.ts (Node >= 22.18 strips TS types).
// Georgian narration never falls back to a browser voice (Edge's Georgian voice is Azure ka-GE-EkaNeural): when Gemini fails, the
// narrator shows the error or the sign-in hint instead. Other languages keep their matching browser voice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { browserFallbackVoice, browserVoiceAllowed, isGeorgianSpeech } from '../georgianVoicePolicy.ts';

interface FakeVoice { name: string; lang: string }
const eka: FakeVoice = { name: 'Microsoft Eka Online (Natural) - Georgian (Georgia)', lang: 'ka-GE' };
const jenny: FakeVoice = { name: 'Microsoft Jenny Online (Natural) - English (United States)', lang: 'en-US' };
// Stand-in for naturalSpeech.pickNaturalVoice: the first voice of the same language.
const pick = (voices: FakeVoice[], lang: string) => voices.find((v) => v.lang.split('-')[0] === lang.split(/[-_]/)[0].toLowerCase()) ?? null;

test('every spelling of Georgian is Georgian; other "ka..." languages are not', () => {
  for (const lang of ['ka', 'ka-GE', 'KA-ge', 'ka_GE', ' ka-GE ']) assert.equal(isGeorgianSpeech(lang), true, lang);
  for (const lang of ['en-US', 'de', 'kab', 'kk-KZ', '']) assert.equal(isGeorgianSpeech(lang), false, lang);
  assert.equal(browserVoiceAllowed('ka-GE'), false);
  assert.equal(browserVoiceAllowed('en-US'), true);
});

test('Georgian gets no browser voice after a Gemini failure, even with Eka installed, and the voice list is never read', () => {
  let listed = 0;
  const listVoices = () => { listed += 1; return [eka, jenny]; };
  assert.equal(browserFallbackVoice('ka-GE', listVoices, pick), null);
  assert.equal(browserFallbackVoice('ka', listVoices, pick), null);
  assert.equal(listed, 0);
});

test('other languages still continue in their matching browser voice, or show the failure when there is none', () => {
  assert.equal(browserFallbackVoice('en-US', () => [eka, jenny], pick), jenny);
  assert.equal(browserFallbackVoice('en-US', () => [eka], pick), null);
});
