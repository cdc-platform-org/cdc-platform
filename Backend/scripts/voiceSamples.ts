/**
 * Stage-0 listening test for the 35-minute lesson work: the same Georgian mentor paragraph spoken by each candidate voice,
 * once with raw digits and once with digits written as words, so a person can pick the voice and decide whether numbers
 * need a text rule. Prints only lengths and speaking speed, never the Speech key. Writes MP3s into the folder given as argv[2].
 * Run: pnpm exec ts-node scripts/voiceSamples.ts <outDir>
 */
import fs from 'fs';
import path from 'path';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { isTtsConfigured, synthesizeSpeech } from '../src/services/ai/azureSpeechService';
import { escapeSsml, normalizeTextForSpeech } from '../src/services/ai/speechSsml';
import { NARRATION_VOICES } from '../src/services/ai/speechVoices';
import { probeDurationSeconds } from '../src/services/learning/lessonVideoRender';

const RAW =
  'გამარჯობა! დღეს ვისწავლით, როგორ მუშაობს JavaScript-ში ცვლადები. წარმოიდგინე, რომ ცვლადი არის პატარა ყუთი, რომელშიც რაიმე მნიშვნელობას ინახავ. ' +
  'მაგალითად, თუ დაწერ let age = 25, კომპიუტერი დაიმახსოვრებს რიცხვს 25. რას ფიქრობ, რა მოხდება, თუ მოგვიანებით ამ ყუთში 30 ჩავდოთ? ' +
  'სწორია, ძველი მნიშვნელობა შეიცვლება. გახსოვდეს მთავარი: const-ით შექმნილი ცვლადი აღარ იცვლება, let-ით კი შეიძლება. ' +
  '2024 წელს ამ ორი სიტყვით იწყება თითქმის ყველა პროგრამა.';
const WORDS = RAW.replace(/\b2024\b/g, 'ორი ათას ოცდაოთხი').replace(/\b25\b/g, 'ოცდახუთი').replace(/\b30\b/g, 'ოცდაათი');

const VOICES = ['ka-GE-EkaNeural', 'ka-GE-GiorgiNeural'];
// Pacing variants of the chosen voice (Azure only: the Edge stand-in ignores pauses). Judged by ear, one at a time.
const VARIANTS: Array<{ label: string; speed: number; pitch: string; pause: number }> = [
  { label: 'slow-low', speed: 0.9, pitch: '-3%', pause: 480 },
  { label: 'default', speed: 0.96, pitch: '-1%', pause: 420 },
  { label: 'brisk', speed: 1.0, pitch: '0%', pause: 340 },
  { label: 'warm-pauses', speed: 0.94, pitch: '-2%', pause: 560 },
];

async function edge(text: string, voice: string, locale: string, speed: number, pitch: string): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(escapeSsml(normalizeTextForSpeech(text, locale)), { rate: speed, pitch });
    const chunks: Buffer[] = [];
    for await (const chunk of audioStream) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  } finally {
    tts.close();
  }
}

async function variants(outDir: string) {
  for (const v of VARIANTS) {
    const audio = await synthesizeSpeech({ text: WORDS, voiceShortName: VOICES[0], voiceLocale: NARRATION_VOICES.ka.locale, speed: v.speed, pitch: v.pitch, sentencePauseMs: v.pause });
    const file = path.join(outDir, `Eka_variant_${v.label}.mp3`);
    fs.writeFileSync(file, audio);
    console.log(`${path.basename(file)}: ${(await probeDurationSeconds(file)).toFixed(1)} s (speed ${v.speed}, pitch ${v.pitch}, pause ${v.pause} ms)`);
  }
}

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error('Usage: voiceSamples.ts <outDir>');
  // Without a local Speech key the free Edge neural voices (same voice names, lower bitrate) stand in: good for comparing voices and
  // number reading, not for judging final audio quality.
  const azure = isTtsConfigured();
  console.log(azure ? 'Engine: Azure Speech' : 'Engine: Edge fallback (no Azure key in this environment)');
  fs.mkdirSync(outDir, { recursive: true });
  const base = NARRATION_VOICES.ka;
  for (const voice of VOICES) {
    for (const [label, text] of [['raw-digits', RAW], ['digits-as-words', WORDS]] as const) {
      const audio = azure
        ? await synthesizeSpeech({ text, voiceShortName: voice, voiceLocale: base.locale, speed: base.speed, pitch: base.pitch, sentencePauseMs: base.sentencePauseMs })
        : await edge(text, voice, base.locale, base.speed, base.pitch);
      const file = path.join(outDir, `${voice.replace('ka-GE-', '').replace('Neural', '')}_${label}.mp3`);
      fs.writeFileSync(file, audio);
      const seconds = await probeDurationSeconds(file);
      const words = text.split(/\s+/).length;
      console.log(`${path.basename(file)}: ${seconds.toFixed(1)} s, ${text.length} chars, ${words} words, ${Math.round((words / seconds) * 60)} words/min`);
    }
  }
}

main().then(async () => { if (isTtsConfigured()) await variants(process.argv[2]); }).catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
