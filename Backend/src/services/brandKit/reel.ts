/**
 * Reel normaliser: any product preview MP4 (the studio renders 1080x1350, no
 * audio) -> an Instagram/Facebook Reels-safe file: 1080x1920 9:16 (padded on
 * the brand background), H.264 High yuv420p 30 fps, AAC stereo (a silent
 * anullsrc track when the source has none, since IG rejects some audio-less
 * Reels), +faststart, at most 15 s. Optional transparent PNG overlays from
 * ./templates.ts: a persistent brand frame and a hook card that fades out
 * after ~2.5 s. Exports: normaliseReel, buildReelArgs, probeMedia, MediaProbe.
 *
 * ffmpeg: productAgent/video/render.ts resolveFfmpeg (FFMPEG_PATH in Docker,
 * ffmpeg-static locally). Overlay/fade/anullsrc are in both builds.
 */
import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { resolveFfmpeg } from '../productAgent/video/render';
import { brandKit } from './config';

export const REEL = { width: 1080, height: 1920, fps: 30, maxSeconds: 15 };

function run(args: string[], timeoutMs: number): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(resolveFfmpeg(), args, { windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr = (stderr + d.toString()).slice(-20_000)));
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
      resolve({ code, stderr });
    });
  });
}

export interface MediaProbe {
  videoCodec: string;
  width: number;
  height: number;
  fps: number;
  pixFmt: string;
  durationSeconds: number;
  audioCodec: string | null;
}

/** Parses `ffmpeg -i` (ffmpeg-static ships no ffprobe). */
export async function probeMedia(file: string): Promise<MediaProbe> {
  const { stderr } = await run(['-hide_banner', '-i', file], 30_000);
  const dur = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const video = stderr.match(/Video: (\w+)[^,]*, (\w+)[^,]*(?:\([^)]*\))?, (\d+)x(\d+)[^\n]*?([\d.]+) fps/);
  if (!dur || !video) throw new Error(`Could not probe media: ${stderr.slice(0, 300)}`);
  const audio = stderr.match(/Audio: (\w+)/);
  return {
    videoCodec: video[1],
    pixFmt: video[2],
    width: Number(video[3]),
    height: Number(video[4]),
    fps: Number(video[5]),
    durationSeconds: Number(dur[1]) * 3600 + Number(dur[2]) * 60 + Number(dur[3]),
    audioCodec: audio ? audio[1] : null,
  };
}

export interface ReelArgsInput {
  input: string;
  output: string;
  hasAudio: boolean;
  framePng?: string;
  hookPng?: string;
  hookSeconds?: number;
  maxSeconds?: number;
}

/** Pure: the full ffmpeg argument list (unit-tested). */
export function buildReelArgs(o: ReelArgsInput): string[] {
  const { width: W, height: H, fps } = REEL;
  const bg = brandKit().palette.background.replace('#', '0x');
  const hook = o.hookSeconds ?? 2.6;
  const inputs = ['-i', o.input, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'];
  const parts = [`[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=${bg},fps=${fps},setsar=1[base]`];
  let last = 'base';
  let idx = 2;
  if (o.framePng) {
    inputs.push('-loop', '1', '-i', o.framePng);
    parts.push(`[${idx}:v]format=rgba[frame]`, `[${last}][frame]overlay=0:0:shortest=1[framed]`);
    last = 'framed';
    idx++;
  }
  if (o.hookPng) {
    inputs.push('-loop', '1', '-t', String(hook + 0.4), '-i', o.hookPng);
    parts.push(
      `[${idx}:v]format=rgba,fade=t=in:st=0:d=0.35:alpha=1,fade=t=out:st=${(hook - 0.45).toFixed(2)}:d=0.45:alpha=1[hook]`,
      `[${last}][hook]overlay=0:0:eof_action=pass:enable='lte(t,${hook})'[hooked]`
    );
    last = 'hooked';
  }
  parts.push(`[${last}]format=yuv420p[v]`);
  return [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    ...inputs,
    '-filter_complex', parts.join(';'),
    '-map', '[v]',
    '-map', o.hasAudio ? '0:a:0' : '1:a:0',
    '-threads', '2',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-profile:v', 'high',
    '-crf', '21',
    '-pix_fmt', 'yuv420p',
    '-r', String(fps),
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ar', '44100',
    '-ac', '2',
    // anullsrc is endless: stop with the video, and never past the Reels cap.
    '-shortest',
    '-t', String(o.maxSeconds ?? REEL.maxSeconds),
    '-movflags', '+faststart',
    o.output,
  ];
}

export async function normaliseReel(
  video: Buffer,
  opts: { framePng?: Buffer; hookPng?: Buffer; maxSeconds?: number; timeoutMs?: number } = {}
): Promise<{ mp4: Buffer; probe: MediaProbe }> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cdc-reel-'));
  try {
    const input = path.join(dir, 'in.mp4');
    const output = path.join(dir, 'reel.mp4');
    await fs.writeFile(input, video);
    const source = await probeMedia(input);
    const framePng = opts.framePng ? path.join(dir, 'frame.png') : undefined;
    const hookPng = opts.hookPng ? path.join(dir, 'hook.png') : undefined;
    if (framePng) await fs.writeFile(framePng, opts.framePng!);
    if (hookPng) await fs.writeFile(hookPng, opts.hookPng!);
    const res = await run(buildReelArgs({ input, output, hasAudio: !!source.audioCodec, framePng, hookPng, maxSeconds: opts.maxSeconds }), opts.timeoutMs ?? 240_000);
    if (res.code !== 0) throw new Error(`Reel normalisation failed (${res.code}): ${res.stderr.slice(-400)}`);
    return { mp4: await fs.readFile(output), probe: await probeMedia(output) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
