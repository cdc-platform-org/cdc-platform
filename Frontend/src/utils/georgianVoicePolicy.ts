// Which narrations may be read by the browser's own speechSynthesis voice. Georgian may not (owner rule 2026-12-19: Georgian is spoken
// by Gemini TTS only). Edge's Georgian browser voice ("Microsoft Eka Online (Natural)") is Azure's ka-GE-EkaNeural, so a Gemini failure
// (401, 429, 501, network) that fell back to the browser voice would put Azure back on air. VIPAudioNarrator.tsx asks here before it
// speaks with a browser voice; utils/naturalSpeech.ts keeps the same rule for its short exercises.
// It also picks the narration language from the TEXT rather than the page locale (speechLangForText) and the cloud endpoint of each
// piece (cloudSpeechRoute). Both use the 20% Georgian-letter line of the API's POST /tts/read-aloud (Backend/src/routes/tts.ts), which
// the Azure proxy pages/api/tts.ts refuses from the other side: a Georgian forum thread on /en goes to Gemini, not to Azure's Jenny.
// No imports on purpose: the Node test runner loads this file directly (__tests__/georgianVoicePolicy.test.ts).

/** True when `speechLang` is Georgian: 'ka', 'ka-GE', also 'KA_ge'. Other languages that merely start with "ka" (Kabyle 'kab') are not. */
export const isGeorgianSpeech = (speechLang: string): boolean => speechLang.trim().toLowerCase().split(/[-_]/)[0] === 'ka';

/** False for Georgian, whatever voices the device has installed. */
export const browserVoiceAllowed = (speechLang: string): boolean => !isGeorgianSpeech(speechLang);

/**
 * The browser voice to continue with after cloud speech failed, or null to show the failure instead. For Georgian the voice list is
 * not even read, so no device voice can be picked by mistake.
 */
export function browserFallbackVoice<V>(speechLang: string, listVoices: () => V[], pick: (voices: V[], speechLang: string) => V | null): V | null {
  if (!browserVoiceAllowed(speechLang)) return null;
  return pick(listVoices(), speechLang);
}

/** A text is Georgian from this share of Georgian letters on. Same number as MIN_GEORGIAN_SHARE in Backend/src/routes/tts.ts: keep in step. */
export const MIN_GEORGIAN_SHARE = 0.2;
const GEORGIAN_LETTER = /[\u10A0-\u10FF\u1C90-\u1CBF]/;

/** Share of Georgian letters (Mkhedruli, Mtavruli, the old scripts) among all letters; 0 for a text without letters. */
export function georgianShare(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  return letters.length ? letters.filter((c) => GEORGIAN_LETTER.test(c)).length / letters.length : 0;
}

// The parts normalizeTextForSpeech (utils/speechSsml.ts) takes out before Azure reads a text, with the same patterns in the same
// order: code fences, inline-code backticks, image markdown (alt text included), link targets (the link text stays) and bare URLs.
// Keep the two in step: the Azure proxy refuses on the normalized text, so a code fence cannot outvote the Georgian next to it.
export const spokenPart = (text: string): string =>
  text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ');

/**
 * Georgian for routing and refusing: 20% of the letters as written (the API's own check on what it receives) OR of the letters that
 * are spoken. Either way such a text never goes to Azure.
 */
export const isGeorgianText = (text: string): boolean => georgianShare(text) >= MIN_GEORGIAN_SHARE || georgianShare(spokenPart(text)) >= MIN_GEORGIAN_SHARE;

/**
 * The BCP-47 tag to narrate `text` with, for callers whose text may be in another language than the page (forum threads, tutor
 * answers): 'ka-GE' when at least 20% of its spoken letters are Georgian, 'en-US' otherwise. Only Georgian versus not is decided here:
 * other texts keep the en-US voice they had before. A text with no spoken letters (emoji, numbers, a bare link) follows the page.
 */
export function speechLangForText(text: string, pageLang: string): 'ka-GE' | 'en-US' {
  const spoken = spokenPart(text);
  if (!/\p{L}/u.test(spoken)) return isGeorgianSpeech(pageLang) ? 'ka-GE' : 'en-US';
  return georgianShare(spoken) >= MIN_GEORGIAN_SHARE ? 'ka-GE' : 'en-US';
}

/**
 * Where one piece of cloud speech goes, decided per piece because both servers check per piece: 'gemini' (the API's POST
 * /tts/read-aloud) for a Georgian piece, 'azure' (the Next proxy /api/tts, English voice) for any other, also inside a Georgian
 * narration (a code listing or an English quote the API would refuse with 400). So no piece is sent where it will be refused, and
 * Azure never gets a piece the proxy calls Georgian.
 */
export const cloudSpeechRoute = (text: string): 'gemini' | 'azure' => (isGeorgianText(text) ? 'gemini' : 'azure');

/**
 * The text to send to /tts/read-aloud for a 'gemini' piece: as written when the API accepts it (>= 20% Georgian as written, and the
 * audio cache key stays what it was), else its spoken part — the Georgian letters were outvoted only by a link or code the voice skips.
 */
export const geminiRequestText = (text: string): string => (georgianShare(text) >= MIN_GEORGIAN_SHARE ? text : spokenPart(text).trim());

/**
 * The pieces a browser voice may still read after cloud speech failed in a non-Georgian narration: those before the next Georgian
 * piece (which only Gemini may speak; Edge's English "Online" voices are Azure too). `stoppedEarly` = Georgian pieces were left out,
 * so the reader is told instead of the narration ending as if complete.
 */
export function browserReadablePrefix(pieces: string[]): { text: string; stoppedEarly: boolean } {
  const georgianAt = pieces.findIndex((piece) => cloudSpeechRoute(piece) === 'gemini');
  const readable = georgianAt === -1 ? pieces : pieces.slice(0, georgianAt);
  return { text: readable.join(' ').trim(), stoppedEarly: georgianAt !== -1 };
}
