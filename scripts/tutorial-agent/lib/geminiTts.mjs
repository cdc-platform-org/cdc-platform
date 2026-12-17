// Gemini TTS voiceover for the tutorial agent (--tts gemini, and the automatic choice for Georgian): the same model, voices and delivery style
// the lesson player uses (Backend/src/services/ai/geminiTtsVoices.ts, kept equal by a test). The agent is plain JS and cannot import that file.
// The key comes from the settings loader and is sent as a header, never in a URL or a log line.
import { writeFileSync } from 'node:fs';

export const GEMINI_TTS_MODEL = 'gemini-2.5-pro-preview-tts'; // owner's pick for Georgian (2026-12-17); equal to the backend
export const GEMINI_VOICES = ['Aoede', 'Kore', 'Sulafat', 'Charon'];
export const DEFAULT_GEMINI_VOICE = 'Aoede';
const PCM_RATE = 24_000;
const ATTEMPTS = 3;
// Rate limits: calls are spaced apart so a long video does not hit the per-minute quota, and a 429 is retried with a growing wait
// (the server's Retry-After wins) instead of failing the render. Other errors keep the short ATTEMPTS retry.
export const MIN_GAP_MS = 1500;
export const RATE_LIMIT_ATTEMPTS = 6;
export const BACKOFF_BASE_MS = 5000;
export const BACKOFF_MAX_MS = 60_000;
const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lastCallAt = 0;
export function backoffMs(attempt, retryAfter) {
  const secs = Number(retryAfter);
  if (Number.isFinite(secs) && secs > 0) return Math.min(secs * 1000, BACKOFF_MAX_MS);
  return Math.min(BACKOFF_BASE_MS * 2 ** (attempt - 1), BACKOFF_MAX_MS);
}

const STYLE_KA =
  'წაიკითხე სუფთა, ბუნებრივი, თბილი და მეგობრული ქართულით, როგორც გამოცდილმა და ყურადღებიანმა მენტორმა. ' +
  'ისაუბრე ცოცხალი ადამიანური ინტონაციით, ბუნებრივი პაუზებით, ყოველგვარი რობოტული ან მონოტონური ჟღერადობის გარეშე. ' +
  'ინგლისური პროგრამირების ტერმინები და კოდი წარმოთქვი ბუნებრივად, როგორც ინგლისური სიტყვები: ';
const STYLE_OTHER =
  'Read this as an experienced, warm and attentive mentor teaching a lesson: natural human intonation, natural pauses, ' +
  'no robotic or monotone delivery. Pronounce English code and technical terms naturally: ';
export const stylePrompt = (langCode) => (langCode === 'ka' ? STYLE_KA : STYLE_OTHER);

/** Raw 16-bit mono PCM -> WAV bytes (the model returns headerless PCM). */
export function pcmToWav(pcm, sampleRate = PCM_RATE) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

export function checkVoice(voice) {
  if (!GEMINI_VOICES.includes(voice)) throw new Error(`Gemini voice must be one of ${GEMINI_VOICES.join(', ')} (got "${voice}").`);
  return voice;
}

export async function geminiClip(env, { langCode, voice, text, file }, { fetchImpl = fetch, sleep = realSleep, now = Date.now } = {}) {
  if (!env.GEMINI_API_KEY) throw new Error('Gemini TTS needs GEMINI_API_KEY (environment or the backend env file).');
  checkVoice(voice);
  let last = 'no audio returned';
  let other = 0; // non-429 failures; 429s have their own, longer budget
  for (let attempt = 1; attempt <= RATE_LIMIT_ATTEMPTS; attempt++) {
    let wait = 1500 * Math.max(other, 1);
    const gap = MIN_GAP_MS - (now() - lastCallAt);
    if (gap > 0) await sleep(gap);
    lastCallAt = now();
    try {
      const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: stylePrompt(langCode) + text }] }],
          generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        }),
        signal: AbortSignal.timeout(90_000),
      });
      if (res.ok) {
        const json = await res.json();
        const b64 = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData?.data;
        if (b64) { writeFileSync(file, pcmToWav(Buffer.from(b64, 'base64'))); return; }
        last = 'the model returned no audio';
      } else {
        last = `HTTP ${res.status}`;
        if (res.status === 429) wait = backoffMs(attempt, res.headers?.get?.('retry-after'));
        else other++;
        // A bad request or a bad key will not get better by trying again.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw new Error(`Gemini TTS request failed (${last}). Check GEMINI_API_KEY.`);
      }
    } catch (err) {
      if (/^Gemini TTS request failed/.test(err.message)) throw err;
      last = err.name === 'TimeoutError' || err.name === 'AbortError' ? 'timed out' : 'network error';
      other++;
    }
    if (other >= ATTEMPTS) break;
    if (attempt < RATE_LIMIT_ATTEMPTS) await sleep(wait);
  }
  throw new Error(`Gemini TTS failed after retries (${last}).`);
}
