// Which narrations may be read by the browser's own speechSynthesis voice. Georgian may not (owner rule 2026-12-19: Georgian is spoken
// by Gemini TTS only). Edge's Georgian browser voice ("Microsoft Eka Online (Natural)") is Azure's ka-GE-EkaNeural, so a Gemini failure
// (401, 429, 501, network) that fell back to the browser voice would put Azure back on air. VIPAudioNarrator.tsx asks here before it
// speaks with a browser voice; utils/naturalSpeech.ts keeps the same rule for its short exercises.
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
