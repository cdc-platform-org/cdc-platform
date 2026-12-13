/**
 * The instructor's voice for AI lesson videos: Azure Speech (SSML pacing) when configured, Microsoft Edge
 * neural voices otherwise. Loudness and tone are mastered once over the whole lesson in lessonVideoRender.ts.
 */
import fs from 'fs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { isTtsConfigured, synthesizeSpeech } from '../ai/azureSpeechService';
import { escapeSsml, normalizeTextForSpeech } from '../ai/speechSsml';

export type VideoLanguage = 'en' | 'ka';
/** Every site language the tutorial videos (services/videoTutorials) can be spoken in; lesson videos stay on VideoLanguage. */
export type NarrationLanguage = VideoLanguage | 'de' | 'es' | 'fr' | 'uk' | 'tr' | 'hy' | 'az';

// A touch slower and lower than the default: an instructor explaining, not a reader getting through text.
export const NARRATION: Record<NarrationLanguage, { voice: string; locale: string; speed: number; pitch: string; sentencePauseMs: number }> = {
  en: { voice: 'en-US-AvaMultilingualNeural', locale: 'en-US', speed: 0.95, pitch: '-2%', sentencePauseMs: 380 },
  ka: { voice: 'ka-GE-EkaNeural', locale: 'ka-GE', speed: 0.96, pitch: '-1%', sentencePauseMs: 420 },
  de: { voice: 'de-DE-KatjaNeural', locale: 'de-DE', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  es: { voice: 'es-ES-ElviraNeural', locale: 'es-ES', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  fr: { voice: 'fr-FR-DeniseNeural', locale: 'fr-FR', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  uk: { voice: 'uk-UA-PolinaNeural', locale: 'uk-UA', speed: 0.96, pitch: '-1%', sentencePauseMs: 410 },
  tr: { voice: 'tr-TR-EmelNeural', locale: 'tr-TR', speed: 0.96, pitch: '-1%', sentencePauseMs: 400 },
  hy: { voice: 'hy-AM-AnahitNeural', locale: 'hy-AM', speed: 0.96, pitch: '-1%', sentencePauseMs: 420 },
  az: { voice: 'az-AZ-BanuNeural', locale: 'az-AZ', speed: 0.96, pitch: '-1%', sentencePauseMs: 410 },
};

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
  const { voice, locale, speed, pitch, sentencePauseMs } = NARRATION[language];
  if (isTtsConfigured()) {
    try {
      const audio = await synthesizeSpeech({ text, voiceShortName: voice, voiceLocale: locale, speed, pitch, sentencePauseMs });
      await fs.promises.writeFile(outMp3, audio);
      return 'azure';
    } catch (err) {
      console.error(`[lessonNarration] Azure Speech failed, using the Edge voice: ${err instanceof Error ? err.message : err}`);
    }
  }
  await fs.promises.writeFile(outMp3, await edgeSpeech(text, language));
  return 'edge';
}
