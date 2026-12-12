/**
 * Turns a storyboard into the lesson MP4: slide layers (lessonSlideSvg.ts), pictures (lessonImages.ts),
 * narration (lessonNarration.ts), then ffmpeg: Ken Burns motion per photo, crossfades between slides and one
 * mastering pass over the whole voice track. Everything runs in child processes or sharp's own threads, so a
 * render never freezes the API process.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import sharp from 'sharp';
import ffmpegStatic from 'ffmpeg-static';
import { lessonPhoto } from './lessonImages';
import { VideoLanguage, synthesizeNarration } from './lessonNarration';
import { PhotoBox, SLIDE_HEIGHT, SLIDE_WIDTH, buildSlideSvg, photoBox } from './lessonSlideSvg';
import type { SlideSpec } from './lessonStoryboard';

export type { VideoLanguage } from './lessonNarration';
export type { SlideSpec } from './lessonStoryboard';

const FPS = 25;
export const FADE_SECONDS = 0.6;
const LEAD_SECONDS = FADE_SECONDS + 0.1; // quiet before the voice, so it does not start inside the crossfade
const TAIL_SECONDS = 0.55;
const ZOOM = 0.1;

// Rumble out, a little less mud and more presence, gentle compression, then broadcast-style loudness.
export const MASTERING =
  'highpass=f=75,equalizer=f=220:t=q:w=1:g=-1.5,equalizer=f=3200:t=q:w=1.2:g=2,' +
  'acompressor=threshold=-18dB:ratio=2.5:attack=12:release=220,loudnorm=I=-16:TP=-1.5:LRA=11';

// The container sets FFMPEG_PATH to Debian's ffmpeg; locally the bundled static binary is used.
function runFfmpeg(args: string[], timeoutMs = 15 * 60_000): Promise<{ failed: boolean; stderr: string }> {
  const bin = process.env.FFMPEG_PATH || ffmpegStatic;
  if (!bin) return Promise.reject(new Error('ffmpeg binary not found'));
  return new Promise((resolve) => {
    execFile(bin, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs }, (err, _stdout, stderr) => {
      resolve({ failed: Boolean(err), stderr: String(stderr || err?.message || '') });
    });
  });
}

export async function ffmpeg(step: string, args: string[], timeoutMs?: number): Promise<void> {
  const result = await runFfmpeg(['-y', '-hide_banner', '-loglevel', 'error', ...args], timeoutMs);
  if (result.failed) throw new Error(`ffmpeg ${step} failed: ${result.stderr.slice(-300)}`);
}

export async function probeDurationSeconds(mediaFile: string): Promise<number> {
  // `ffmpeg -i` with no output exits non-zero but prints the duration.
  const { stderr } = await runFfmpeg(['-i', mediaFile]);
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) throw new Error('Could not read the narration length.');
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** Cuts the photo to the window's shape, larger than shown so that zooming stays sharp and smooth. */
async function preparePhoto(picture: Buffer, box: PhotoBox, out: string): Promise<boolean> {
  try {
    await sharp(picture)
      .resize(Math.round(box.width * 1.5), Math.round(box.height * 1.5), { fit: 'cover', position: 'attention' })
      .jpeg({ quality: 92 })
      .toFile(out);
    return true;
  } catch {
    return false;
  }
}

/** One slide as silent video: the moving photo under the still text layer, or just the text layer. */
async function renderSegment(layer: string, photo: { file: string; box: PhotoBox } | null, index: number, seconds: number, out: string): Promise<void> {
  const frames = Math.round(seconds * FPS);
  const encode = ['-frames:v', String(frames), '-r', String(FPS), '-an', '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', out];
  if (!photo) {
    await ffmpeg('slide', ['-loop', '1', '-framerate', String(FPS), '-i', layer, ...encode]);
    return;
  }
  const { box } = photo;
  // Alternate slow zoom in and zoom out.
  const zoom = index % 2 === 0 ? `1+${ZOOM}*on/${frames}` : `${1 + ZOOM}-${ZOOM}*on/${frames}`;
  const filter =
    `[1:v]zoompan=z='${zoom}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${box.width}x${box.height}:fps=${FPS}[photo];` +
    `[0:v][photo]overlay=${box.x}:${box.y}[base];[base][2:v]overlay=0:0,format=yuv420p[v]`;
  await ffmpeg('photo slide', [
    '-f', 'lavfi', '-i', `color=c=0x0A0F24:s=${SLIDE_WIDTH}x${SLIDE_HEIGHT}:r=${FPS}`,
    '-i', photo.file,
    '-i', layer,
    '-filter_complex', filter,
    '-map', '[v]',
    ...encode,
  ]);
}

/** The video filter that crossfades the segments: each one starts FADE_SECONDS before the previous ends. */
export function crossfadeGraph(durations: number[]): string {
  const inputs = durations.map((_, i) => `[${i}:v]settb=AVTB,fps=${FPS}[s${i}]`);
  let previous = 's0';
  let offset = 0;
  for (let i = 1; i < durations.length; i++) {
    offset += durations[i - 1] - FADE_SECONDS;
    inputs.push(`[${previous}][s${i}]xfade=transition=fade:duration=${FADE_SECONDS}:offset=${offset.toFixed(2)}[x${i}]`);
    previous = `x${i}`;
  }
  inputs.push(`[${previous}]format=yuv420p[v]`);
  return inputs.join(';');
}

export async function renderSlidesToMp4(courseTitle: string, slides: SlideSpec[], language: VideoLanguage, outMp4: string): Promise<number> {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'cdc-course-vid-'));
  const at = (name: string) => path.join(tmpDir, name);
  try {
    const durations: number[] = [];
    const segments: string[] = [];
    const voices: string[] = [];

    for (let i = 0; i < slides.length; i++) {
      const slide = slides[i];
      const mp3 = at(`voice_${i}.mp3`);
      await synthesizeNarration(slide.narration, language, mp3);
      // Whole frames, so picture and voice stay in step over many slides.
      const seconds = Math.ceil(((await probeDurationSeconds(mp3)) + LEAD_SECONDS + TAIL_SECONDS + FADE_SECONDS) * FPS) / FPS;
      durations.push(seconds);

      const box = photoBox(slide.visualLayout);
      const picture = box ? await lessonPhoto(slide.imagePrompt) : null;
      const photo = box && picture && (await preparePhoto(picture, box, at(`photo_${i}.jpg`))) ? { file: at(`photo_${i}.jpg`), box } : null;

      const svg = buildSlideSvg(
        {
          ...slide,
          counter: `CDC Academy • ${i + 1} / ${slides.length}`,
          footer: language === 'ka' ? `${courseTitle} • გახმოვანებულია AI ლექტორის მიერ` : `${courseTitle} • Narrated by an AI instructor`,
        },
        { hasPhoto: !!photo }
      );
      await sharp(Buffer.from(svg)).png().toFile(at(`layer_${i}.png`));
      await renderSegment(at(`layer_${i}.png`), photo, i, seconds, at(`seg_${i}.mp4`));
      segments.push(at(`seg_${i}.mp4`));

      // The voice track mirrors the picture: each slide's share ends where the next one starts to fade in.
      const share = i === slides.length - 1 ? seconds : seconds - FADE_SECONDS;
      await ffmpeg('voice', ['-i', mp3, '-af', `adelay=${LEAD_SECONDS * 1000}:all=1,apad`, '-t', share.toFixed(2), '-ar', '48000', '-ac', '1', at(`voice_${i}.wav`)]);
      voices.push(at(`voice_${i}.wav`));
    }

    await fs.promises.writeFile(at('voices.txt'), voices.map((f) => `file '${f.replace(/\\/g, '/')}'`).join('\n'), 'utf8');
    await ffmpeg('voice track', ['-f', 'concat', '-safe', '0', '-i', at('voices.txt'), '-c', 'copy', at('voice.wav')]);

    const total = durations.reduce((sum, d) => sum + d, 0) - FADE_SECONDS * (durations.length - 1);
    const audio = `[${segments.length}:a]${MASTERING},afade=t=in:st=0:d=0.4,afade=t=out:st=${Math.max(0, total - 0.9).toFixed(2)}:d=0.9,aresample=48000[a]`;
    await ffmpeg('final mix', [
      ...segments.flatMap((s) => ['-i', s]),
      '-i', at('voice.wav'),
      '-filter_complex', `${crossfadeGraph(durations)};${audio}`,
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k',
      '-t', total.toFixed(2),
      '-movflags', '+faststart',
      outMp4,
      // Long lessons need longer: up to 8 s of encoding for each second of video on a busy small server.
    ], Math.max(15 * 60_000, total * 8000));
    return Math.round(total);
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true });
  }
}
