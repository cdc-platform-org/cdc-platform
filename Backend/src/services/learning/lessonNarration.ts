/**
 * The instructor's voice for AI lesson videos and tutorial videos: Azure AI Speech Neural voices (SSML pacing, 48 kHz) when
 * AZURE_SPEECH_KEY is set; the free Microsoft Edge neural voices only when it is not. Loudness and tone are mastered once over the whole lesson in lessonVideoRender.ts.
 */
import fs from 'fs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { isTtsConfigured, synthesizeSpeech } from '../ai/azureSpeechService';
import { isGeminiTtsConfigured, synthesizeGeminiSpeech } from '../ai/geminiTtsService';
import { DEFAULT_NARRATION_VOICE } from '../ai/geminiTtsVoices';
import { escapeSsml, normalizeTextForSpeech } from '../ai/speechSsml';
import { NARRATION_VOICES, NarrationVoice } from '../ai/speechVoices';

export type VideoLanguage = 'en' | 'ka';

/**
 * Which engine speaks a language when nobody picked a voice: Georgian by Gemini TTS (the natural Georgian voice, its default voice, audio cached by text),
 * every other language by Azure Neural, to spare Gemini credits. Without a Gemini key Georgian stays on Azure, as before.
 */
export const defaultEngineFor = (language: string): 'gemini' | 'azure' => (language === 'ka' && isGeminiTtsConfigured() ? 'gemini' : 'azure');
/** Every site language the tutorial videos (services/videoTutorials) can be spoken in; lesson videos stay on VideoLanguage. */
export type NarrationLanguage = VideoLanguage | 'de' | 'es' | 'fr' | 'uk' | 'tr' | 'hy' | 'az';

// The voices and pacing (one premium Azure Neural voice per site locale) live in ai/speechVoices.ts.
export const NARRATION: Record<NarrationLanguage, NarrationVoice> = NARRATION_VOICES;

async function edgeSpeech(text: string, language: NarrationLanguage): Promise<Buffer> {
  const { voice, locale, speed, pitch } = NARRATION[language];
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    // The library puts the text straight into SSML, so it must be escaped. Pauses come from punctuation here:
    // the Edge endpoint accepts no <break>.
    const { audioStream } = tts.toStream(escapeSsml(normalizeTextForSpeech(text, locale)), { rate: speed, pitch });
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) chunks.push(chunk as Buffer);
    const audio = Buffer.concat(chunks);
    if (!audio.length) throw new Error(`Speech synthesis (${voice}) returned no audio.`);
    return audio;
  } finally {
    tts.close();
  }
}

/** Which engine and voice really spoke a video, for the admin to see (a downgrade must never be silent). */
export interface VoiceReport {
  engine: 'gemini' | 'azure' | 'edge';
  /** Short name of the voice that spoke; for Azure the fallback voice when the flagship one was rejected. */
  voice: string;
  /** True when Azure rejected the flagship voice and its sibling voice spoke instead. */
  fallbackVoice: boolean;
}

/**
 * The free Edge voices (24 kHz, noticeably robotic, an unofficial Microsoft service) are only for local development. In production a missing
 * Azure Speech key must stop the render with a clear message instead of publishing a video in a worse voice; set TTS_ALLOW_EDGE_FALLBACK=true to
 * allow it on purpose.
 */
export const isEdgeFallbackAllowed = (): boolean => process.env.TTS_ALLOW_EDGE_FALLBACK === 'true' || process.env.NODE_ENV !== 'production';

/**
 * Writes the narration audio and says which engine spoke it; `report` (optional) collects the voice that spoke. With `gemini` the line is
 * spoken by Gemini TTS in that voice (WAV, cached by voice + block + text); a failure surfaces and never falls back to another engine,
 * so a video is never published in a voice the learner did not pick. Without it: Azure Neural (MP3), as before.
 */
export async function synthesizeNarration(text: string, language: NarrationLanguage, outMp3: string, report?: { current?: VoiceReport }, gemini?: { voice: string; blockKey: string }): Promise<'gemini' | 'azure' | 'edge'> {
  // An explicit choice (the learner's voice picker) wins; otherwise the per-language default above applies. A Gemini failure surfaces, never a silent engine switch.
  gemini ??= defaultEngineFor(language) === 'gemini' ? { voice: DEFAULT_NARRATION_VOICE, blockKey: 'default' } : undefined;
  if (gemini) {
    const { wav } = await synthesizeGeminiSpeech({ text, voice: gemini.voice, blockKey: gemini.blockKey, language });
    await fs.promises.writeFile(outMp3, wav);
    if (report) report.current = { engine: 'gemini', voice: gemini.voice, fallbackVoice: false };
    return 'gemini';
  }
  const { voice, fallbackVoice, locale, speed, pitch, sentencePauseMs } = NARRATION[language];
  if (isTtsConfigured()) {
    // No silent downgrade to the Edge voice when Azure is configured: a failure surfaces so the job can be retried
    // instead of publishing a video in a different (lower-quality) voice.
    let spoke = voice;
    const audio = await synthesizeSpeech({ text, voiceShortName: voice, fallbackVoiceShortName: fallbackVoice, voiceLocale: locale, speed, pitch, sentencePauseMs, onVoice: (v) => { spoke = v; } });
    await fs.promises.writeFile(outMp3, audio);
    // One fallback line is enough to flag the whole video: the voice changed mid-video.
    if (report) report.current = { engine: 'azure', voice: spoke, fallbackVoice: spoke !== voice || !!report.current?.fallbackVoice };
    return 'azure';
  }
  if (!isEdgeFallbackAllowed()) {
    throw new Error('Azure Speech is not configured (AZURE_SPEECH_KEY / AZURE_SPEECH_REGION). Rendering is blocked so the video is not voiced by the low-quality Edge fallback.');
  }
  await fs.promises.writeFile(outMp3, await edgeSpeech(text, language));
  if (report) report.current = { engine: 'edge', voice, fallbackVoice: false };
  return 'edge';
}
