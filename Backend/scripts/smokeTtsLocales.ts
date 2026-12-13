/**
 * Live smoke test: synthesizes one sentence per site locale through the platform's Azure Neural TTS path
 * (services/ai/speechVoices.ts -> azureSpeechService.ts) and checks each returns real MP3 audio.
 * Needs AZURE_SPEECH_KEY + AZURE_SPEECH_REGION in the environment. Run: pnpm ts-node --transpile-only scripts/smokeTtsLocales.ts
 */
import { synthesizeSpeech } from '../src/services/ai/azureSpeechService';
import { NARRATION_VOICES, SITE_LOCALES } from '../src/services/ai/speechVoices';

const SAMPLES: Record<string, string> = {
  ka: 'გამარჯობა! კეთილი იყოს შენი მობრძანება პლატფორმაზე. დავიწყოთ პირველი გაკვეთილით.',
  en: 'Hello! Welcome to the platform. Let us start with the first lesson.',
  de: 'Hallo! Willkommen auf der Plattform. Beginnen wir mit der ersten Lektion.',
  es: '¡Hola! Bienvenido a la plataforma. Empecemos con la primera lección.',
  fr: 'Bonjour ! Bienvenue sur la plateforme. Commençons par la première leçon.',
  uk: 'Привіт! Ласкаво просимо на платформу. Почнімо з першого уроку.',
  tr: 'Merhaba! Platforma hoş geldiniz. İlk dersle başlayalım.',
  hy: 'Բարև! Բարի գալուստ հարթակ։ Սկսենք առաջին դասից։',
  az: 'Salam! Platformaya xoş gəlmisiniz. Gəlin birinci dərslə başlayaq.',
};

async function main() {
  let failed = 0;
  for (const lang of SITE_LOCALES) {
    const { voice, fallbackVoice, locale, speed, pitch, sentencePauseMs } = NARRATION_VOICES[lang];
    try {
      const audio = await synthesizeSpeech({ text: SAMPLES[lang], voiceShortName: voice, fallbackVoiceShortName: fallbackVoice, voiceLocale: locale, speed, pitch, sentencePauseMs });
      // MP3 starts with an ID3 tag or an MPEG frame sync (0xFF 0xEx/0xFx).
      const isMp3 = audio.length > 2000 && ((audio[0] === 0x49 && audio[1] === 0x44 && audio[2] === 0x33) || (audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0));
      console.log(`${isMp3 ? 'OK  ' : 'BAD '} ${lang} ${voice} -> ${audio.length} bytes`);
      if (!isMp3) failed++;
    } catch (err) {
      failed++;
      console.log(`FAIL ${lang} ${voice}: ${err instanceof Error ? err.message : err}`);
    }
  }
  console.log(failed ? `${failed} locale(s) failed` : 'All 9 locales returned valid audio');
  process.exit(failed ? 1 : 0);
}
void main();
