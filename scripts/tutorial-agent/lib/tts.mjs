// English (British) voiceover, one clip per step. Azure AI Speech (the platform's TTS) when configured; otherwise the
// edge-tts CLI if installed (free neural voices), then the offline Windows voice, then silence timed to the text.
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runFfmpeg } from './ffmpeg.mjs';
import { estimateSeconds } from './storyboard.mjs';

// The owner's chosen voice (British). Not AZURE_SPEECH_VOICE_EN: that one belongs to the children's books.
export const DEFAULT_VOICE = 'en-GB-SoniaNeural';
const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);
// A copy in the agent's own .venv wins over one on PATH.
const LOCAL_EDGE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.venv', process.platform === 'win32' ? 'Scripts/edge-tts.exe' : 'bin/edge-tts');
const edgeCommand = () => (existsSync(LOCAL_EDGE) ? LOCAL_EDGE : 'edge-tts');
const hasEdge = () => spawnSync(edgeCommand(), ['--help'], { windowsHide: true }).status === 0;

export function pickProvider(env, requested = 'auto') {
  if (requested !== 'auto') return requested;
  if (env.AZURE_SPEECH_KEY && env.AZURE_SPEECH_REGION) return 'azure';
  if (hasEdge()) return 'edge';
  return process.platform === 'win32' ? 'windows' : 'silent';
}

function azureHost(env) {
  const region = env.AZURE_SPEECH_REGION;
  if (!/^[a-z0-9]+$/i.test(region)) throw new Error('AZURE_SPEECH_REGION should be a plain region name such as "westeurope".');
  return `https://${region}.tts.speech.microsoft.com/cognitiveservices`;
}

async function azureClip(env, voice, text, file) {
  const res = await fetch(`${azureHost(env)}/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': env.AZURE_SPEECH_KEY,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-48khz-192kbitrate-mono-mp3',
      'User-Agent': 'cdc-tutorial-agent',
    },
    body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-GB"><voice name="${escapeXml(voice)}">${escapeXml(text)}</voice></speak>`,
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Azure Speech failed (HTTP ${res.status}). Check AZURE_SPEECH_KEY / AZURE_SPEECH_REGION.`);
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

export async function synthesize({ provider, voice, env, bin, text, dir, index }) {
  const base = path.join(dir, `step-${index}`);
  if (provider === 'azure') { await azureClip(env, voice, text, `${base}.mp3`); return `${base}.mp3`; }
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
  throw new Error(`Unknown TTS provider "${provider}" (auto, azure, windows, edge, silent).`);
}
