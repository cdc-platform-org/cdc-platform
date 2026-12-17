/**
 * The narration voices of Gemini TTS that learners can pick in the lesson player, and the one validation point for them.
 * Only voices that scripts/voiceCompareHd.ts really produced Georgian audio for are listed (Aoede, Kore, Sulafat, Charon);
 * `Leda` was sampled there too but is not offered. The model call and the audio cache live in geminiTtsService.ts.
 * The learner page keeps its own copy of the ids (Frontend/src/components/videoTutorials/narrationVoices.ts): keep both in step.
 */
import { z } from 'zod';

/**
 * The TTS model. Default Pro, not Flash: the owner picked it by ear for Georgian (2026-12-17); it costs about twice Flash per audio
 * second and has its own per-model daily request quota (Tier 1: Flash TTS stopped at 100/day; one request = one narration line).
 * The GEMINI_TTS_MODEL app setting switches it without a code change, from an allowlist since the name goes into the request URL
 * (the tutorial agent keeps its own copy of the default: scripts/tutorial-agent/lib/geminiTts.mjs). The model is part of the audio
 * cache key (geminiTtsService.ts), so a switch regenerates a lesson's narration once instead of serving the old model's audio.
 */
export const GEMINI_TTS_MODELS = ['gemini-2.5-pro-preview-tts', 'gemini-2.5-flash-preview-tts', 'gemini-3.1-flash-tts-preview', 'gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
export const DEFAULT_GEMINI_TTS_MODEL = 'gemini-2.5-pro-preview-tts';
export function resolveGeminiTtsModel(value: string | undefined): string {
  const name = (value ?? '').trim();
  if (!name) return DEFAULT_GEMINI_TTS_MODEL;
  if ((GEMINI_TTS_MODELS as readonly string[]).includes(name)) return name;
  console.warn(`[geminiTts] GEMINI_TTS_MODEL is not a known TTS model; using ${DEFAULT_GEMINI_TTS_MODEL}.`);
  return DEFAULT_GEMINI_TTS_MODEL;
}
export const GEMINI_TTS_MODEL = resolveGeminiTtsModel(process.env.GEMINI_TTS_MODEL);

export const NARRATION_VOICE_IDS = ['Aoede', 'Kore', 'Sulafat', 'Charon'] as const;
export type NarrationVoiceId = (typeof NARRATION_VOICE_IDS)[number];
export const DEFAULT_NARRATION_VOICE: NarrationVoiceId = 'Aoede';

/** Allowlist check: the voice name is the only value from a client that reaches the model call and the storage key. */
export const narrationVoiceSchema = z.enum(NARRATION_VOICE_IDS);
export const isNarrationVoice = (v: unknown): v is NarrationVoiceId => narrationVoiceSchema.safeParse(v).success;
/** Anything that is not an offered voice (missing, free text) becomes the default. */
export const resolveNarrationVoice = (v: unknown): NarrationVoiceId => (isNarrationVoice(v) ? v : DEFAULT_NARRATION_VOICE);

/**
 * The delivery instruction put in front of the text (Gemini TTS follows a natural-language direction). Bump when it changes:
 * it is part of the cache key, so old audio is not served for a new style.
 */
export const NARRATION_STYLE_VERSION = 'v1';

const STYLE_KA =
  'წაიკითხე სუფთა, ბუნებრივი, თბილი და მეგობრული ქართულით, როგორც გამოცდილმა და ყურადღებიანმა მენტორმა. ' +
  'ისაუბრე ცოცხალი ადამიანური ინტონაციით, ბუნებრივი პაუზებით, ყოველგვარი რობოტული ან მონოტონური ჟღერადობის გარეშე. ' +
  'ინგლისური პროგრამირების ტერმინები და კოდი წარმოთქვი ბუნებრივად, როგორც ინგლისური სიტყვები: ';
const STYLE_OTHER =
  'Read this as an experienced, warm and attentive mentor teaching a lesson: natural human intonation, natural pauses, ' +
  'no robotic or monotone delivery. Pronounce English code and technical terms naturally: ';

export const narrationStylePrompt = (language: string): string => (language === 'ka' ? STYLE_KA : STYLE_OTHER);
