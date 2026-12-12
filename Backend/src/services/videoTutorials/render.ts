/**
 * Renders ONE tutorial video (one language): a caption slide per spoken line, the voice-over (lessonNarration.ts: Azure Speech,
 * Edge voice as fallback), optional background music mixed under the voice, and an .srt with the exact caption timing.
 * Captions are burned in by drawing them into the slide picture (sharp/SVG, same Georgian-capable font as lesson videos), so the
 * ffmpeg build needs no subtitle filter. Each line is spoken and shown on its own, so timing comes from the measured audio length.
 * Orchestration, queue and storage: jobs.ts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { synthesizeNarration } from '../learning/lessonNarration';
import { MASTERING, ffmpeg, probeDurationSeconds } from '../learning/lessonVideoRender';
import { escapeXml, wrapLines } from '../learning/lessonSlideSvg';
import { TutorialLanguage, formatSrt, splitCaptions } from './script';

const W = 1280;
const H = 720;
const FPS = 25;
const GAP_SECONDS = 0.3; // breath after each caption
const END_SECONDS = 2.5; // the music rings out under a still last slide
export const MAX_CAPTIONS = 60;
const FONT = 'Noto Sans Georgian, Noto Sans, Sylfaen, Segoe UI, Arial, sans-serif';

export interface MusicInput { file: string; volume: number }
export interface RenderResult { seconds: number; srt: string }
export type Progress = (done: number, total: number) => void;

/** A caption slide: brand header, item title, the caption in a box above the player-controls safe area, a progress bar. */
export function captionSvg(title: string, caption: string, index: number, total: number, language: TutorialLanguage): string {
  const font = 38;
  const lines = wrapLines(caption, Math.floor((W - 200) / (font * 0.6)), 3);
  const boxH = lines.length * font * 1.4 + 44;
  const boxY = H - 96 - boxH;
  const titleLines = wrapLines(title, 30, 2);
  const text = (x: number, y: number, size: number, fill: string, value: string, extra = '') =>
    `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" fill="${fill}"${extra}>${escapeXml(value)}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0A0F24"/><stop offset="0.6" stop-color="#1E1B4B"/><stop offset="1" stop-color="#0E4A5C"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<circle cx="1120" cy="140" r="260" fill="#7C3AED" fill-opacity="0.16"/><circle cx="160" cy="600" r="220" fill="#06B6D4" fill-opacity="0.12"/>
<rect x="64" y="56" width="196" height="44" rx="22" fill="#FFFFFF" fill-opacity="0.12"/>${text(88, 87, 24, '#E2E8F0', 'CDC Academy', ' font-weight="700"')}
${text(W - 64 - 90, 87, 22, '#94A3B8', language === 'ka' ? 'ტუტორიალი' : 'Tutorial', ' text-anchor="middle"')}
${titleLines.map((l, i) => text(64, 190 + i * 72, 58, '#F8FAFC', l, ' font-weight="700"')).join('\n')}
<rect x="64" y="${190 + titleLines.length * 72 - 30}" width="96" height="6" rx="3" fill="#22D3EE"/>
<rect x="${(W - 1080) / 2}" y="${boxY}" width="1080" height="${boxH}" rx="22" fill="#020617" fill-opacity="0.72" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="1.5"/>
${lines.map((l, i) => text(W / 2, boxY + 22 + font * 1.05 + i * font * 1.4, font, '#FFFFFF', l, ' text-anchor="middle"')).join('\n')}
<rect x="64" y="${H - 54}" width="${W - 128}" height="6" rx="3" fill="#FFFFFF" fill-opacity="0.15"/>
<rect x="64" y="${H - 54}" width="${Math.round(((W - 128) * (index + 1)) / total)}" height="6" rx="3" fill="#22D3EE"/>
</svg>`;
}

/**
 * The audio filter graph: the mastered voice (input 1) with optional music (input 2) beneath it. The music loops (-stream_loop on
 * the input), fades in and out, and is ducked by the voice (sidechain) so words stay crisp; the mix is capped by a limiter.
 */
export function audioGraph(totalSeconds: number, music: { volume: number } | null): string {
  const t = totalSeconds.toFixed(2);
  const voice = `[1:a]${MASTERING},aresample=48000,apad,atrim=0:${t}`;
  if (!music) return `${voice},alimiter=limit=0.97[a]`;
  const volume = Math.min(1, Math.max(0, music.volume)).toFixed(3);
  const fadeOutAt = Math.max(0, totalSeconds - 2.5).toFixed(2);
  return [
    `${voice},asplit[v1][v2]`,
    `[2:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${t},volume=${volume},afade=t=in:st=0:d=1.5,afade=t=out:st=${fadeOutAt}:d=2.5[m]`,
    `[v1]aformat=channel_layouts=stereo[vs]`,
    `[v2]aformat=channel_layouts=stereo[vk]`,
    `[m][vk]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=400[md]`,
    `[vs][md]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.97[a]`,
  ].join(';');
}

export async function renderTutorialVideo(params: {
  title: string;
  script: string;
  language: TutorialLanguage;
  music: MusicInput | null;
  outMp4: string;
  onProgress?: Progress;
}): Promise<RenderResult> {
  const captions = splitCaptions(params.script);
  if (!captions.length) throw new Error('The script is empty.');
  if (captions.length > MAX_CAPTIONS) throw new Error(`The script is too long: ${captions.length} caption lines (max ${MAX_CAPTIONS}). Shorten it.`);

  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cdc-tutorial-'));
  const at = (name: string) => path.join(dir, name);
  const lines = (files: string[], durations?: number[]) =>
    files.map((f, i) => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'${durations ? `\nduration ${durations[i].toFixed(3)}` : ''}`).join('\n');
  try {
    const cues: { start: number; end: number; text: string }[] = [];
    const durations: number[] = [];
    const voices: string[] = [];
    const images: string[] = [];
    let cursor = 0;
    for (let i = 0; i < captions.length; i++) {
      params.onProgress?.(i, captions.length);
      const mp3 = at(`v${i}.mp3`);
      await synthesizeNarration(captions[i], params.language, mp3);
      const spoken = await probeDurationSeconds(mp3);
      // Whole frames, so picture and voice stay in step over many captions.
      const seconds = Math.ceil((spoken + GAP_SECONDS) * FPS) / FPS;
      await ffmpeg('voice', ['-i', mp3, '-af', 'apad', '-t', seconds.toFixed(3), '-ar', '48000', '-ac', '1', at(`v${i}.wav`)]);
      await sharp(Buffer.from(captionSvg(params.title, captions[i], i, captions.length, params.language))).png().toFile(at(`s${i}.png`));
      cues.push({ start: cursor, end: cursor + spoken, text: captions[i] });
      cursor += seconds;
      durations.push(seconds);
      voices.push(at(`v${i}.wav`));
      images.push(at(`s${i}.png`));
    }
    durations[durations.length - 1] += END_SECONDS;
    const total = cursor + END_SECONDS;

    await fs.promises.writeFile(at('voices.txt'), lines(voices), 'utf8');
    await ffmpeg('voice track', ['-f', 'concat', '-safe', '0', '-i', at('voices.txt'), '-c', 'copy', at('voice.wav')]);
    // The concat demuxer ignores the duration of the last entry unless the file is listed once more.
    await fs.promises.writeFile(at('images.txt'), `${lines(images, durations)}\nfile '${images[images.length - 1].replace(/\\/g, '/')}'`, 'utf8');

    const musicArgs = params.music ? ['-stream_loop', '-1', '-i', params.music.file] : [];
    await ffmpeg(
      'final mix',
      [
        '-f', 'concat', '-safe', '0', '-i', at('images.txt'),
        '-i', at('voice.wav'),
        ...musicArgs,
        '-filter_complex', `[0:v]fps=${FPS},format=yuv420p[v];${audioGraph(total, params.music)}`,
        '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '22', '-tune', 'stillimage',
        '-c:a', 'aac', '-b:a', '160k',
        '-t', total.toFixed(2),
        '-movflags', '+faststart',
        params.outMp4,
      ],
      Math.max(10 * 60_000, total * 6000)
    );
    params.onProgress?.(captions.length, captions.length);
    return { seconds: Math.round(total), srt: formatSrt(cues) };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}
