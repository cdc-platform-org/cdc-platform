/**
 * Product preview video — renders the MP4s with ffmpeg and probes them.
 * Exports: resolveFfmpeg, ffmpegVersion, renderPreviewVideo, probeVideo, VideoProbe.
 *
 * Binary: FFMPEG_PATH (the production image installs Debian's ffmpeg and
 * sets it, see Backend/Dockerfile) or the ffmpeg-static package locally.
 * Each render is time-boxed and its temp folder always removed.
 */
import { spawn } from 'child_process';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import ffmpegStatic from 'ffmpeg-static';
import { buildFfmpegArgs, planSlideshow, SlideshowPlan, VideoSize } from './filterGraph';

export function resolveFfmpeg(): string {
  const bin = process.env.FFMPEG_PATH || (ffmpegStatic as unknown as string | null);
  if (!bin || (!process.env.FFMPEG_PATH && !existsSync(bin))) throw new Error('ffmpeg binary not found (set FFMPEG_PATH or install ffmpeg-static).');
  return bin;
}

function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString()));
    child.stderr.on('data', (d) => (stderr += d.toString()));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`ffmpeg timed out after ${Math.round(timeoutMs / 1000)} s`));
    }, timeoutMs);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/** First line of `ffmpeg -version` (startup self-check log). */
export async function ffmpegVersion(): Promise<string> {
  const { stdout, stderr } = await run(resolveFfmpeg(), ['-version'], 15_000);
  return (stdout || stderr).split('\n')[0].trim();
}

/** One MP4 of the given size from the mockup images. Returns the file bytes and the timing plan. */
export async function renderPreviewVideo(images: Buffer[], size: VideoSize, opts: { targetSeconds?: number; timeoutMs?: number } = {}): Promise<{ mp4: Buffer; plan: SlideshowPlan }> {
  const plan = planSlideshow(images.length, { targetSeconds: opts.targetSeconds });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cdc-video-'));
  try {
    const inputs: string[] = [];
    for (let i = 0; i < images.length; i++) {
      const file = path.join(dir, `in-${i}.jpg`);
      // Pre-size once with sharp (cheaper than letting zoompan scale huge
      // mockups): the whole mockup fitted in, on a blurred fill of itself,
      // so 4:3 gallery images are not cropped in the square/portrait frame.
      const W = Math.round(size.width * 1.25);
      const H = Math.round(size.height * 1.25);
      const flat = await sharp(images[i]).flatten({ background: '#ffffff' }).toBuffer();
      const bg = await sharp(flat).resize(W, H, { fit: 'cover' }).blur(30).modulate({ brightness: 0.9 }).toBuffer();
      const fg = await sharp(flat).resize(W, H, { fit: 'inside' }).toBuffer();
      await sharp(bg).composite([{ input: fg, gravity: 'centre' }]).jpeg({ quality: 90 }).toFile(file);
      inputs.push(file);
    }
    const out = path.join(dir, `out-${size.id}.mp4`);
    const res = await run(resolveFfmpeg(), buildFfmpegArgs(inputs, size, plan, out), opts.timeoutMs ?? 180_000);
    if (res.code !== 0) throw new Error(`ffmpeg failed (${res.code}): ${res.stderr.slice(-400)}`);
    return { mp4: await fs.readFile(out), plan };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

export interface VideoProbe {
  codec: string;
  width: number;
  height: number;
  fps: number;
  durationSeconds: number;
  pixFmt: string;
}

/** Reads codec/size/fps/duration from `ffmpeg -i` output (works with ffmpeg-static, which ships no ffprobe). */
export async function probeVideo(file: string): Promise<VideoProbe> {
  const { stderr } = await run(resolveFfmpeg(), ['-hide_banner', '-i', file], 30_000);
  const dur = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const video = stderr.match(/Video: (\w+)[^,]*, (\w+)[^,]*(?:\([^)]*\))?, (\d+)x(\d+)[^\n]*?([\d.]+) fps/);
  if (!dur || !video) throw new Error(`Could not probe video: ${stderr.slice(0, 300)}`);
  return {
    codec: video[1],
    pixFmt: video[2],
    width: Number(video[3]),
    height: Number(video[4]),
    fps: Number(video[5]),
    durationSeconds: Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]),
  };
}
