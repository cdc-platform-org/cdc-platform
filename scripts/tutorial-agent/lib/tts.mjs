// Voiceover, one clip per step, in any of the nine site languages. Azure AI Speech Neural voices (the platform's TTS, 48 kHz, lib/languages.mjs)
// are the default for every language except Georgian, which uses Gemini TTS (lib/geminiTts.mjs); without AZURE_SPEECH_KEY/REGION the agent stops instead of silently using a worse voice. The free edge-tts CLI, the offline
// Windows voice (English only) and silence are still available, but only when asked for explicitly with --tts.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFfmpeg } from './ffmpeg.mjs';
import { geminiClip } from './geminiTts.mjs';
import { LANGUAGES } from './languages.mjs';
import { estimateSeconds } from './storyboard.mjs';

// Voice of the free edge-tts engine for English (British), used only with --tts edge. Azure voices come from languages.mjs.
export const DEFAULT_VOICE = 'en-GB-SoniaNeural';
const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
// A copy in the agent's own .venv wins over one on PATH.
const LOCAL_EDGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.venv', process.platform === 'win32' ? 'Scripts/edge-tts.exe' : 'bin/edge-tts');
const edgeCommand = () => (existsSync(LOCAL_EDGE) ? LOCAL_EDGE : 'edge-tts');
const hasEdge = () => spawnSync(edgeCommand(), ['--help'], { windowsHide: true }).status === 0;

/** Languages whose automatic voice is Gemini TTS (the natural Georgian voice); every other language stays on Azure Neural to spare Gemini credits. */
export const GEMINI_LANGUAGES = ['ka'];

export function pickProvider(env, requested = 'auto', langCode) {
  // Owner rule (2026-12-19): Georgian is never voiced by Azure, Edge or Windows, also not on request. 'silent' (no voice) stays for dry runs.
  if (GEMINI_LANGUAGES.includes(langCode) && !['auto', 'gemini', 'silent'].includes(requested)) {
    throw new Error(`Georgian narration uses Gemini TTS only; --tts ${requested} is not allowed for "${langCode}" (use auto, gemini or silent).`);
  }
  if (requested !== 'auto') {
    if (requested === 'gemini' && !env.GEMINI_API_KEY) throw new Error('--tts gemini needs GEMINI_API_KEY (environment or the backend env file).');
    if (requested === 'edge' && !hasEdge()) throw new Error('--tts edge needs edge-tts installed (see README).');
    return requested;
  }
  if (GEMINI_LANGUAGES.includes(langCode)) {
    if (env.GEMINI_API_KEY) return 'gemini';
    throw new Error('No GEMINI_API_KEY: Georgian narration uses Gemini TTS only (no Azure fallback). Set the key, or render without a voice with --tts silent.');
  }
  if (env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION) return 'azure';
  throw new Error('No Azure Speech credentials (AZURE_SPEECH_KEY and AZURE_SPEECH_REGION). Set them for the native Azure Neural voices, or choose a lower-quality engine on purpose with --tts edge|windows|silent.');
}

function azureHost(env) {
  const region = env.AZURE_SPEECH_REGION;
  if (!/^[a-z0-9]+$/i.test(region)) throw new Error('AZURE_SPEECH_REGION should be a plain region name such as "westeurope".');
  return `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
}

/** SSML of one clip: language tag, calm presenter pacing (rate, pitch) and a pause after every sentence. */
export function buildSsml({ text, voice, locale, rate = 0.96, pitch = '-1%', pauseMs = 400 }) {
  const sentences = (text.match(/[^.!?។։]+[.!?։]*/g) ?? [text]).map((x) => x.trim()).filter(Boolean);
  const body = sentences.map((x) => escapeXml(x)).join(`<break time="${pauseMs}ms"/>`);
  const percent = `${rate >= 1 ? '+' : ''}${Math.round((rate - 1) * 100)}%`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${locale}"><voice name="${escapeXml(voice)}"><prosody rate="${percent}" pitch="${pitch}">${body}</prosody></voice></speak>`;
}

async function azureClip(env, lang, voiceName, text, file) {
  const res = await fetch(`${azureHost(env)}/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-48khz-192kbitrate-mono-mp3',
      'User-Agent': 'cdc-tutorial-agent',
    },
    body: buildSsml({ text, voice: voiceName, locale: lang.locale, rate: lang.rate, pitch: lang.pitch, pauseMs: lang.pauseMs }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    // A voice this resource does not offer (400/404) gets its proven sibling once; the caller is told, never left guessing.
    if ((res.status === 400 || res.status === 404) && lang.fallbackVoice && voiceName !== lang.fallbackVoice) return azureClip(env, lang, lang.fallbackVoice, text, file);
    throw new Error(`Azure Speech failed (HTTP ${res.status}). Check AZURE_SPEECH_KEY / AZURE_SPEECH_REGION.`);
  }
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

function windowsClip(text, file) {
  // Text and path travel through environment variables, so nothing is interpolated into the script.
  const script = "$ErrorActionPreference = 'Stop'; " + 'Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; ' +
    "try { $s.SelectVoiceByHints('Female', 'Adult', 0, [Globalization.CultureInfo]'en-GB') } catch {}; " +
    '$s.SetOutputToWaveFile($env:TTS_OUT); $s.Speak($env:TTS_TEXT); $s.Dispose()';
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, TTS_TEXT: text, TTS_OUT: file }, windowsHide: true, encoding: 'utf8',
  });
  if (res.status !== 0) throw new Error(`Windows speech failed: ${String(res.stderr).slice(0, 300)}`);
}

export async function synthesize({ provider, voice, langCode = 'en', lang = LANGUAGES.en, env, bin, text, dir, index, log = () => {} }) {
  const base = path.join(dir, `step-${index}`);
  if (provider === 'azure') { await azureClip(env, lang, voice || lang.voice, text, `${base}.mp3`); return `${base}.mp3`; }
  if (provider === 'gemini') { await geminiClip(env, { langCode, voice, text, file: `${base}.wav` }, { log }); return `${base}.wav`; }
  if (provider === 'windows') { windowsClip(text, `${base}.wav`); return `${base}.wav`; }
  if (provider === 'edge') {
    const res = spawnSync(edgeCommand(), ['--voice', voice || DEFAULT_VOICE, `--text=${text}`, '--write-media', `${base}.mp3`], { windowsHide: true });
    if (res.status !== 0) throw new Error('edge-tts failed (it needs an internet connection). Try --tts windows.');
    return `${base}.mp3`;
  }
  if (provider === 'silent') {
    await runFfmpeg(bin, ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', estimateSeconds(text).toFixed(2), `${base}.wav`]);
    return `${base}.wav`;
  }
  throw new Error(`Unknown TTS provider "${provider}" (auto, azure, gemini, windows, edge, silent).`);
}
