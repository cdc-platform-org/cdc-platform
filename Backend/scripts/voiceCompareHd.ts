/**
 * Listening comparison for the lesson narrator: the same Georgian mentor paragraph spoken by the candidate Gemini TTS voices (and two
 * Azure HD voices for reference), written as WAV/MP3 files into argv[2]. Voices that produced audio here are the ones offered in
 * src/services/ai/geminiTtsVoices.ts. Keys come from the process environment only (set GEMINI_API_KEY / AZURE_SPEECH_KEY /
 * AZURE_SPEECH_REGION yourself); the script reads no files for secrets and never prints a key.
 * Run: pnpm exec ts-node scripts/voiceCompareHd.ts <outDir>
 */
import fs from 'fs';
import path from 'path';

const TEXT =
  'გამარჯობა! დღეს ვისწავლით, როგორ მუშაობს JavaScript-ში ცვლადები. წარმოიდგინე, რომ ცვლადი არის პატარა ყუთი, რომელშიც რაიმე მნიშვნელობას ინახავ. ' +
  'მაგალითად, თუ დაწერ let age = 25, კომპიუტერი დაიმახსოვრებს რიცხვს ოცდახუთი. რას ფიქრობ, რა მოხდება, თუ მოგვიანებით ამ ყუთში ოცდაათს ჩავდებთ? ' +
  'სწორია — ძველი მნიშვნელობა შეიცვლება! გახსოვდეს მთავარი: const-ით შექმნილი ცვლადი აღარ იცვლება, let-ით კი შეიძლება.';

const STYLE_PROMPT =
  'წაიკითხე სუფთა, ბუნებრივი, თბილი და მეგობრული ქართულით, როგორც გამოცდილმა და ყურადღებიანმა მენტორმა. ' +
  'ისაუბრე ცოცხალი ადამიანური ინტონაციით, ბუნებრივი პაუზებით, ყოველგვარი რობოტული ან მონოტონური ჟღერადობის გარეშე. ' +
  'ინგლისური პროგრამირების ტერმინები (JavaScript, let, age, const) წარმოთქვი ბუნებრივად: ';

function pcmToWav(pcm: Buffer, sampleRate = 24000, channels = 1, bitDepth = 16): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE((sampleRate * channels * bitDepth) / 8, 28);
  header.writeUInt16LE((channels * bitDepth) / 8, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function geminiTts(model: string, voiceName: string, outFile: string) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('Missing GEMINI_API_KEY');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: STYLE_PROMPT + TEXT }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    }),
  });
  if (!res.ok) {
    console.log(`[SKIP] ${model} (${voiceName}): HTTP ${res.status} - ${(await res.text()).slice(0, 140)}`);
    return;
  }
  const json: any = await res.json();
  const b64 = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!b64) {
    console.log(`[SKIP] ${model} (${voiceName}): no audio returned`);
    return;
  }
  const wav = pcmToWav(Buffer.from(b64, 'base64'));
  fs.writeFileSync(outFile, wav);
  console.log(`[OK] ${path.basename(outFile)} (${(wav.length / 1024).toFixed(0)} KB)`);
}

async function azureHdTts(voice: string, outFile: string) {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return;
  const ssml = `<speak version="1.0" xml:lang="en-US" xmlns="http://www.w3.org/2001/10/synthesis"><voice name="${voice}"><lang xml:lang="ka-GE">${TEXT}</lang></voice></speak>`;
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-48khz-192kbitrate-mono-mp3',
    },
    body: ssml,
  });
  if (!res.ok) {
    console.log(`[SKIP] Azure ${voice}: HTTP ${res.status}`);
    return;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(outFile, buf);
  console.log(`[OK] ${path.basename(outFile)} (${(buf.length / 1024).toFixed(0)} KB)`);
}

async function main() {
  const outDir = process.argv[2];
  if (!outDir) throw new Error('Usage: ts-node scripts/voiceCompareHd.ts <outDir>');
  fs.mkdirSync(outDir, { recursive: true });

  for (const voice of ['Aoede', 'Kore', 'Sulafat', 'Leda', 'Charon']) {
    await geminiTts('gemini-2.5-flash-preview-tts', voice, path.join(outDir, `GeminiFlash_${voice}.wav`));
  }
  await geminiTts('gemini-2.5-pro-preview-tts', 'Aoede', path.join(outDir, 'GeminiPro_Aoede.wav'));

  for (const voice of ['en-US-AvaMultilingualNeural', 'en-US-Ava:DragonHDLatestNeural']) {
    const safe = voice.replace(/[^a-zA-Z0-9_-]/g, '_');
    await azureHdTts(voice, path.join(outDir, `Azure_${safe}.mp3`));
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
