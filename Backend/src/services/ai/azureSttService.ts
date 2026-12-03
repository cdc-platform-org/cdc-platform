/**
 * Azure Speech-to-text for Aia's Speaking skill: one short voice clip in, the
 * recognised text out (Azure's short-audio REST endpoint, <= 60 s per clip, so
 * no SDK / native binding — same "REST over SDK" posture as azureSpeechService.ts).
 *
 * The browser sends 16 kHz / 16-bit / mono PCM WAV (it re-encodes the
 * microphone recording, see Frontend wavRecorder.ts); parseWav() verifies that
 * and measures the clip length, which is also the number of seconds the ledger
 * bills. Not here: limits and cost recording (routes/liveAvatar.ts + usageLedger).
 */
import { AZURE_SPEECH_KEY, AZURE_SPEECH_REGION } from '../../utils/env';
import { AzureSpeechError } from './azureSpeechService';

const STT_REQUEST_TIMEOUT_MS = 20_000;

export interface WavInfo {
  /** Length of the audio — computed from the bytes we will forward, so it is what gets billed. */
  seconds: number;
  /** The validated PCM payload (the data chunk, nothing else). */
  pcm: Buffer;
}

const WAV_RATE = 16000;

/**
 * Validates a RIFF/WAVE buffer is PCM 16 kHz, 16-bit, mono and returns its
 * duration and PCM payload. Throws AzureSpeechError(400) otherwise.
 *
 * The caller must forward toCanonicalWav(pcm), NOT the uploaded buffer: a WAV
 * whose header understates its data (or hides extra chunks) would otherwise be
 * measured as short here while Azure processes - and bills - the whole file.
 */
export function parseWav(buf: Buffer): WavInfo {
  const bad = (why: string) => new AzureSpeechError(`Unsupported audio: ${why}. Send 16 kHz 16-bit mono PCM WAV.`, 400);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') throw bad('not a WAV file');

  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let dataStart = -1;
  let dataBytes = 0;
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= buf.length) {
      if (fmt) throw bad('more than one fmt chunk');
      fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      // A streamed WAV may carry 0xFFFFFFFF as the size; trust the bytes we actually have. Whole samples only.
      dataStart = body;
      dataBytes = Math.min(size, buf.length - body);
      dataBytes -= dataBytes % 2;
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!fmt || dataStart < 0) throw bad('missing fmt/data chunk');
  if (fmt.format !== 1 || fmt.channels !== 1 || fmt.sampleRate !== WAV_RATE || fmt.bits !== 16) throw bad('expected PCM 16 kHz 16-bit mono');
  if (dataBytes === 0) throw bad('the recording is empty');
  return { seconds: dataBytes / (WAV_RATE * 2), pcm: buf.subarray(dataStart, dataStart + dataBytes) };
}

/** A fresh 44-byte header + the validated PCM: the only audio we ever send to Azure. */
export function toCanonicalWav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(WAV_RATE, 24);
  header.writeUInt32LE(WAV_RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export async function recognizeShortAudio(params: { wav: Buffer; locale: string }): Promise<{ text: string }> {
  if (!AZURE_SPEECH_KEY || !AZURE_SPEECH_REGION) {
    throw new AzureSpeechError('Speech recognition is not configured (AZURE_SPEECH_KEY/AZURE_SPEECH_REGION).', 501);
  }
  const url = `https://${AZURE_SPEECH_REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${encodeURIComponent(params.locale)}&format=simple`;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': AZURE_SPEECH_KEY,
        'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
        Accept: 'application/json',
      },
      body: new Uint8Array(params.wav),
      signal: AbortSignal.timeout(STT_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new AzureSpeechError('Azure Speech recognition request timed out.', 503);
    }
    throw err;
  }
  if (!response.ok) {
    // Never echo the upstream body (it can name the resource).
    throw new AzureSpeechError(`Azure Speech recognition failed (HTTP ${response.status}).`, response.status === 429 ? 429 : response.status === 401 || response.status === 403 ? 502 : 503);
  }
  const data = (await response.json().catch(() => null)) as { RecognitionStatus?: string; DisplayText?: string } | null;
  // NoMatch / silence timeouts are normal outcomes (the learner said nothing
  // intelligible), not errors — an empty transcript tells the UI to ask again.
  return { text: data?.RecognitionStatus === 'Success' && typeof data.DisplayText === 'string' ? data.DisplayText.trim() : '' };
}
