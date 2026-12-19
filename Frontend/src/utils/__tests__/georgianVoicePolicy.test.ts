// Run: node --test src/utils/__tests__/georgianVoicePolicy.test.ts (Node >= 22.18 strips TS types).
// Georgian narration never falls back to a browser voice (Edge's Georgian voice is Azure ka-GE-EkaNeural): when Gemini fails, the
// narrator shows the error or the sign-in hint instead. Other languages keep their matching browser voice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { MIN_GEORGIAN_SHARE, browserFallbackVoice, browserReadablePrefix, browserVoiceAllowed, cloudSpeechRoute, geminiRequestText, georgianShare, isGeorgianSpeech, isGeorgianText, speechLangForText, spokenPart } from '../georgianVoicePolicy.ts';
// @ts-expect-error TS5097: see above.
import { normalizeTextForSpeech } from '../speechSsml.ts';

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

// speechLangForText / cloudSpeechRoute: the narration language comes from the text, not from the page locale, so a Georgian forum thread
// or tutor answer on /en is spoken by Gemini (never Azure en-US-JennyNeural or a browser voice), and an English one on /ka goes to Azure.
const georgianThread = 'გამარჯობა ყველას! დღეს ვისაუბრებთ იმაზე, როგორ ვისწავლოთ პროგრამირება ნულიდან.';
const englishThread = 'Hello everyone! Today we talk about learning to code from scratch.';

test('a Georgian text is narrated in Georgian on every page locale, an English one in English', () => {
  for (const page of ['en', 'ka', 'de', 'uk']) {
    assert.equal(speechLangForText(georgianThread, page), 'ka-GE', page);
    assert.equal(speechLangForText(englishThread, page), 'en-US', page);
  }
});

test('the 20% line is the API one: a tutor answer full of code terms is Georgian, one Georgian word in English is not', () => {
  assert.equal(MIN_GEORGIAN_SHARE, 0.2);
  // Same sample as Backend/src/routes/__tests__/ttsGeorgianGemini.test.ts: about a third of the letters are Georgian.
  const mixed = 'ფუნქცია useState აბრუნებს state-ს და setState ფუნქციას: const [count, setCount] = useState(0);';
  assert.ok(georgianShare(mixed) >= 0.2 && georgianShare(mixed) < 0.5);
  assert.equal(speechLangForText(mixed, 'en'), 'ka-GE');
  const english = 'Please read this whole English paragraph aloud for me, და thanks a lot for doing it.';
  assert.ok(georgianShare(english) < 0.2);
  assert.equal(speechLangForText(english, 'ka'), 'en-US');
  // Mtavruli (capital Georgian) counts as Georgian too.
  assert.equal(isGeorgianText('ᲒᲐᲛᲐᲠᲯᲝᲑᲐ'), true);
});

test('code fences and links are not read aloud, so they do not outvote the Georgian sentences around them', () => {
  const answer = 'აი მაგალითი:\n```js\nconst items = list.filter((item) => item.active).map((item) => item.name);\n```\nნახე https://developer.mozilla.org/en-US/docs/Web/JavaScript';
  assert.ok(georgianShare(answer) < 0.2, 'the raw text alone would be English');
  assert.equal(speechLangForText(answer, 'en'), 'ka-GE');
});

test('a text without letters follows the page language', () => {
  assert.equal(speechLangForText('123 🙂 ...', 'ka'), 'ka-GE');
  assert.equal(speechLangForText('123 🙂 ...', 'en'), 'en-US');
  assert.equal(speechLangForText('', 'de'), 'en-US');
});

test('cloud pieces are routed per piece, as both servers check per piece: Georgian to Gemini, any other piece to Azure', () => {
  assert.equal(cloudSpeechRoute(georgianThread), 'gemini');
  // An English piece of a Georgian narration (the API would answer 400) goes to the proxy, a digits-only piece too.
  assert.equal(cloudSpeechRoute(englishThread), 'azure');
  assert.equal(cloudSpeechRoute('123 🙂 ...'), 'azure');
  assert.equal(cloudSpeechRoute('Please read this whole English paragraph aloud for me, და thanks.'), 'azure');
});

test('spokenPart takes out exactly the letters normalizeTextForSpeech takes out before Azure reads the text', () => {
  const samples = [
    'აი კოდი:\n```js\nconst items = list.filter((item) => item.active);\n```\nდა `useState` ჰუკი.',
    'ნახე ![diagram of the request flow](https://cdn.example.test/a.png) და [ეს სტატია](https://example.test/some/long/english/path).',
    'რა არის ეს? https://stackoverflow.com/questions/12345/how-to-filter-an-array-in-javascript',
  ];
  const letters = (text: string) => (text.match(/\p{L}/gu) ?? []).join('');
  for (const sample of samples) assert.equal(letters(spokenPart(sample)), letters(normalizeTextForSpeech(sample, 'en-US')), sample);
});

test('a Georgian post with a long link: Georgian by what is spoken, sent to Gemini without the link so the API accepts it', () => {
  const post = 'რა არის ეს? https://stackoverflow.com/questions/12345/how-to-filter-an-array-in-javascript';
  assert.ok(georgianShare(post) < MIN_GEORGIAN_SHARE, 'as written the link outvotes the Georgian');
  assert.equal(isGeorgianText(post), true);
  assert.equal(cloudSpeechRoute(post), 'gemini');
  const sent = geminiRequestText(post);
  assert.ok(georgianShare(sent) >= MIN_GEORGIAN_SHARE, 'what reaches /tts/read-aloud passes its 20% check');
  // A piece the API already accepts is sent as written, so its audio cache key does not change.
  assert.equal(geminiRequestText(georgianThread), georgianThread);
});

test('after a cloud failure a browser voice reads only up to the next Georgian piece, and says when it stopped early', () => {
  assert.deepEqual(browserReadablePrefix([englishThread, 'Second part.']), { text: `${englishThread} Second part.`, stoppedEarly: false });
  assert.deepEqual(browserReadablePrefix([englishThread, georgianThread, 'Back to English.']), { text: englishThread, stoppedEarly: true });
  assert.deepEqual(browserReadablePrefix([georgianThread, englishThread]), { text: '', stoppedEarly: true });
  assert.deepEqual(browserReadablePrefix([]), { text: '', stoppedEarly: false });
});
