/**
 * The instructor's voice for AI lesson videos and tutorial videos: Azure AI Speech Neural voices (SSML pacing, 48 kHz) when
 * AZURE_SPEECH_KEY is set; the free Microsoft Edge neural voices only when it is not. Loudness and tone are mastered once over the whole lesson in lessonVideoRender.ts.
 */
import fs from 'fs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { isTtsConfigured, synthesizeSpeech } from '../ai/azureSpeechService';
import { escapeSsml, normalizeTextForSpeech } from '../ai/speechSsml';
import { NARRATION_VOICES, NarrationVoice } from '../ai/speechVoices';

export type VideoLanguage = 'en' | 'ka';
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

/** Writes the narration MP3 and says which engine spoke it. */
export async function synthesizeNarration(text: string, language: NarrationLanguage, outMp3: string): Promise<'azure' | 'edge'> {
  const { voice, fallbackVoice, locale, speed, pitch, sentencePauseMs } = NARRATION[language];
  if (isTtsConfigured()) {
    // No silent downgrade to the Edge voice when Azure is configured: a failure surfaces so the job can be retried
    // instead of publishing a video in a different (lower-quality) voice.
    const audio = await synthesizeSpeech({ text, voiceShortName: voice, fallbackVoiceShortName: fallbackVoice, voiceLocale: locale, speed, pitch, sentencePauseMs });
    await fs.promises.writeFile(outMp3, audio);
    return 'azure';
  }
  await fs.promises.writeFile(outMp3, await edgeSpeech(text, language));
  return 'edge';
}
