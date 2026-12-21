/**
 * Georgian speech for everything that is not a lesson/tutorial video (those go through learning/lessonNarration.ts): the read-aloud
 * endpoint (routes/tts.ts), the live avatar (routes/liveAvatar.ts), children's book pages (childrensBook/bookNarrationProviders.ts) and
 * Media Studio. Owner rule (2026-12-19): Georgian is spoken by Gemini TTS only, never Azure.
 * Gemini takes at most MAX_GEMINI_TTS_TEXT characters per call, so long text is split at sentence ends; each piece goes through the
 * cached call in geminiTtsService.ts (same text + voice + model = one paid request ever), the pieces are joined into one WAV, and ffmpeg
 * turns it into what the caller needs (MP3, or the 16 kHz raw PCM the Simli avatar takes), with an optional tempo.
 */
import { spawn } from 'child_process';
import ffmpegStatic from 'ffmpeg-static';
import { DEFAULT_NARRATION_VOICE } from './geminiTtsVoices';
import { GeminiTtsError, MAX_GEMINI_TTS_TEXT, pcmToWav, synthesizeGeminiSpeech } from './geminiTtsService';

/** The longest piece splitForGemini makes by default, a margin under MAX_GEMINI_TTS_TEXT: a text this long is one Gemini call. */
export const GEMINI_PIECE_LIMIT = MAX_GEMINI_TTS_TEXT - 50;

/** Splits at sentence ends (then spaces) into pieces of at most `limit` characters, keeping every word in order. */
export function splitForGemini(text: string, limit = GEMINI_PIECE_LIMIT): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean ? [clean] : [];
  // The second alternative takes a run of end marks with no words in front of it (a leading "…", a lone ". " between sentences):
  // match() skips what no alternative matches, so without it those marks were silently dropped from long texts.
  const sentences = clean.match(/[^.!?։…]+[.!?։…]*\s*|[.!?։…]+\s*/g) ?? [clean];
  const parts: string[] = [];
  let current = '';
  // A piece with no letter or digit (only end marks left over at the end of the text) has nothing to say: sending it alone would cost
  // a paid call that may come back without audio and fail the whole line.
  const push = () => { if (/[\p{L}\p{N}]/u.test(current)) parts.push(current.trim()); current = ''; };
  for (let sentence of sentences) {
    if ((current + sentence).length > limit) push();
    while (sentence.length > limit) {
      const window = sentence.slice(0, limit);
      const space = window.lastIndexOf(' ');
      const cut = space > limit / 2 ? space : limit;
      parts.push(sentence.slice(0, cut).trim());
      sentence = sentence.slice(cut);
    }
    current += sentence;
  }
  push();
  return parts;
}

export interface WavInfo { rate: number; channels: number; bits: number; data: Buffer }

/** The format and the PCM samples of a WAV file (also used by videoTutorials/captionTiming.ts). */
export function readWav(wav: Buffer): WavInfo {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw new GeminiTtsError('Gemini TTS returned audio that is not a WAV file.', 502);
  let offset = 12;
  let fmt: Omit<WavInfo, 'data'> | null = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') fmt = { channels: wav.readUInt16LE(body + 2), rate: wav.readUInt32LE(body + 4), bits: wav.readUInt16LE(body + 14) };
    // Some writers put 0 or a too-large size on a streamed data chunk: take what is there.
    if (id === 'data' && fmt) return { ...fmt, data: wav.subarray(body, Math.min(wav.length, size ? body + size : wav.length)) };
    offset = body + size + (size % 2);
  }
  throw new GeminiTtsError('Gemini TTS returned a WAV file without audio data.', 502);
}

/** One WAV from several pieces; they must share a format (one model, one voice), otherwise this throws rather than produce noise. */
export function joinWavs(wavs: Buffer[]): Buffer {
  const infos = wavs.map(readWav);
  const [first] = infos;
  if (!first) throw new GeminiTtsError('There is no audio to join.', 502);
  if (infos.some((w) => w.rate !== first.rate || w.channels !== first.channels || w.bits !== first.bits)) {
    throw new GeminiTtsError('Gemini TTS returned pieces in different audio formats.', 502);
  }
  return pcmToWav(Buffer.concat(infos.map((w) => w.data)), first.rate, first.channels, first.bits);
}

/**
 * Lesson and tutorial narration pieces (learning/lessonNarration.ts): 2.5 Pro TTS often answers HTTP 500 or cuts the audio short on
 * long text, so a lesson line is spoken in pieces of at most this many characters (sentence ends first) and joined.
 */
export const LESSON_PIECE_LIMIT = 500;

/**
 * `text` of any length (default language Georgian) as one WAV, spoken by `voice` (default Aoede) with `model` (default GEMINI_TTS_MODEL),
 * in pieces of at most `pieceLimit` characters (default GEMINI_PIECE_LIMIT). `deadlineAt` (epoch ms) bounds the model calls' retries
 * for a caller that answers an HTTP request (geminiTtsService.ts callGemini). `models` lists the model that spoke each piece.
 */
export async function geminiSpeechWithModels(params: { text: string; voice?: string; blockKey: string; model?: string; deadlineAt?: number; language?: string; pieceLimit?: number }): Promise<{ wav: Buffer; models: string[] }> {
  const pieces = splitForGemini(params.text, params.pieceLimit ?? GEMINI_PIECE_LIMIT);
  if (!pieces.length) throw new GeminiTtsError('There is no readable text to narrate.', 400);
  const wavs: Buffer[] = [];
  const models: string[] = [];
  // One at a time: the per-minute quota is shared with lesson renders, and the order of the pieces is the order of the speech.
  for (const text of pieces) {
    const piece = await synthesizeGeminiSpeech({ text, voice: params.voice ?? DEFAULT_NARRATION_VOICE, blockKey: params.blockKey, language: params.language ?? 'ka', model: params.model, deadlineAt: params.deadlineAt });
    wavs.push(piece.wav);
    models.push(piece.model);
  }
  return { wav: wavs.length === 1 ? wavs[0] : joinWavs(wavs), models };
}

/** Georgian `text` of any length as one WAV (see geminiSpeechWithModels). */
export async function geminiSpeechWav(params: { text: string; voice?: string; blockKey: string; model?: string; deadlineAt?: number }): Promise<Buffer> {
  return (await geminiSpeechWithModels(params)).wav;
}

/** WAV -> MP3 (24 kHz, 96 kbps mono, as the Azure narration was) or raw 16 kHz 16-bit mono PCM (Simli); `tempo` 0.5-2 keeps the pitch. */
export function transcodeWav(wav: Buffer, opts: { to: 'mp3' | 'pcm16k'; tempo?: number }): Promise<Buffer> {
  const tempo = opts.tempo ?? 1;
  if (!(tempo >= 0.5 && tempo <= 2)) return Promise.reject(new GeminiTtsError('Speech tempo must be between 0.5 and 2.', 400));
  // The container sets FFMPEG_PATH to Debian's ffmpeg; locally the bundled static binary is used.
  const bin = process.env.FFMPEG_PATH || (ffmpegStatic as unknown as string | null);
  if (!bin) return Promise.reject(new Error('ffmpeg binary not found'));
  const filter = tempo === 1 ? [] : ['-filter:a', `atempo=${tempo}`];
  const out = opts.to === 'mp3' ? ['-ar', '24000', '-ac', '1', '-b:a', '96k', '-f', 'mp3'] : ['-ar', '16000', '-ac', '1', '-f', 's16le', '-acodec', 'pcm_s16le'];
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-f', 'wav', '-i', 'pipe:0', ...filter, ...out, 'pipe:1'], { windowsHide: true });
    const chunks: Buffer[] = [];
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 60_000);
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.stderr.on('data', (c: Buffer) => { stderr += c.toString().slice(0, 400); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`ffmpeg could not convert the speech (exit ${code}): ${stderr.trim().slice(0, 200)}`));
    });
    // ffmpeg may close stdin early on bad input: that error is reported by 'close', not thrown here.
    child.stdin.on('error', () => undefined);
    child.stdin.end(wav);
  });
}
