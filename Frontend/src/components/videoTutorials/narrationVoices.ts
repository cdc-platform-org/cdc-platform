// The narrator voices a learner can pick in the lesson player (Gemini TTS) and where the choice is remembered. Keep the ids in step with
// Backend/src/services/ai/geminiTtsVoices.ts; labels are the `voice<Id>` keys of the videoTutorial locale files.
export const NARRATION_VOICES = ['Aoede', 'Kore', 'Sulafat', 'Charon'] as const;
export type NarrationVoice = (typeof NARRATION_VOICES)[number];
export const DEFAULT_VOICE: NarrationVoice = 'Aoede';
const STORAGE_KEY = 'cdc.lessonVoice';

export const isNarrationVoice = (v: unknown): v is NarrationVoice => typeof v === 'string' && (NARRATION_VOICES as readonly string[]).includes(v);

export function readStoredVoice(): NarrationVoice {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return isNarrationVoice(v) ? v : DEFAULT_VOICE;
  } catch {
    return DEFAULT_VOICE;
  }
}

export function storeVoice(voice: NarrationVoice): void {
  try { window.localStorage.setItem(STORAGE_KEY, voice); } catch { /* private mode: the choice just is not remembered */ }
}
