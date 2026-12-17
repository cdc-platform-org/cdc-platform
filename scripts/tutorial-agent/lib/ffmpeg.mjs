// FFmpeg: binary lookup (FFMPEG_PATH, else the Backend's ffmpeg-static), duration probe, and final assembly
// of captured frames + per-step voiceover + burned-in subtitles. Same binary policy as productAgent/video/render.ts.
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

export function resolveFfmpeg(repoRoot, env = {}) {
  // Backend/.env may carry the container's Linux path, so a configured path counts only if it exists here.
  const configured = env.FFMPEG_PATH || process.env.FFMPEG_PATH;
  if (configured && existsSync(configured)) return configured;
  try {
    const bin = createRequire(path.join(repoRoot, 'Backend/package.json'))('ffmpeg-static');
    if (bin && existsSync(bin)) return bin;
  } catch { /* fall through to the message below */ }
  throw new Error('FFmpeg not found. Run `pnpm install` in Backend/ (ffmpeg-static) or set FFMPEG_PATH.');
}

export function runFfmpeg(bin, args, { cwd, allowFailure = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, ['-hide_banner', ...args], { cwd, windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-8000); });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 || allowFailure ? resolve(stderr) : reject(new Error(`ffmpeg failed (${code}): ${stderr.slice(-600)}`))));
  });
}

export async function durationOf(bin, file) {
  const out = await runFfmpeg(bin, ['-i', file], { allowFailure: true });
  const m = out.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
  if (!m) throw new Error(`Could not read the duration of ${path.basename(file)}.`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** concat-demuxer list: each frame stays on screen until the next one arrives. */
export function frameList(frames, endSeconds) {
  const lines = ['ffconcat version 1.0'];
  frames.forEach((frame, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].at : endSeconds;
    lines.push(`file '${frame.file}'`, `duration ${Math.max(0.001, next - frame.at).toFixed(3)}`);
  });
  lines.push(`file '${frames[frames.length - 1].file}'`); // the demuxer ignores the last duration without this
  return `${lines.join('\n')}\n`;
}

/**
 * A slow machine can make a step's clicks outlast its sentence, leaving dead air. Each such step is played back
 * faster so it ends at most `slack` seconds after its voice clip; shorter steps are left alone. Never faster than
 * `maxSpeedup` (1.25x): beyond that the cursor and the scroll visibly rush, which looks worse than a quiet second.
 */
export function retime({ frames, starts, total, durations }, slack = 0.7, maxSpeedup = 1.25) {
  const edges = [0, ...starts, total];
  const scale = edges.slice(1).map((end, i) => {
    const length = end - edges[i];
    const limit = i === 0 ? length : durations[i - 1] + slack; // segment 0 is the lead-in before step 1
    return length > limit ? Math.max(limit / length, 1 / maxSpeedup) : 1;
  });
  const newEdges = [0];
  scale.forEach((k, i) => newEdges.push(newEdges[i] + (edges[i + 1] - edges[i]) * k));
  const at = (t) => {
    let i = 0;
    while (i < scale.length - 1 && t >= edges[i + 1]) i += 1;
    return newEdges[i] + (t - edges[i]) * scale[i];
  };
  return { frames: frames.map((f) => ({ ...f, at: at(f.at) })), starts: newEdges.slice(1, -1), total: newEdges.at(-1) };
}

// libass scales SRT styles against a 288-line canvas, so portrait needs a smaller size than landscape.
const SUBTITLE_STYLE = {
  '16:9': 'FontName=Arial,FontSize=13,Bold=1,BorderStyle=4,BackColour=&H60000000,Outline=1,Shadow=0,MarginV=14',
  '9:16': 'FontName=Arial,FontSize=8,Bold=1,BorderStyle=4,BackColour=&H60000000,Outline=1,Shadow=0,MarginV=28,MarginL=12,MarginR=12',
};

/** Runs inside `workDir` so no Windows path ever has to be escaped inside the filter graph. */
export async function assemble({ bin, workDir, frames, total, clips, srtName, format, width, height, output, font = 'Arial' }) {
  writeFileSync(path.join(workDir, 'frames.ffconcat'), frameList(frames, total));
  const args = ['-y', '-f', 'concat', '-safe', '0', '-i', 'frames.ffconcat'];
  for (const clip of clips) args.push('-i', clip.file);
  const video = `[0:v]fps=30,scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos,` +
    `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,subtitles=${srtName}:force_style='${SUBTITLE_STYLE[format].replace('FontName=Arial', `FontName=${font}`)}',format=yuv420p[v]`;
  const delayed = clips.map((c, i) => `[${i + 1}:a]aresample=48000,adelay=${Math.round(c.at * 1000)}:all=1[a${i}]`);
  const mix = `${clips.map((_, i) => `[a${i}]`).join('')}amix=inputs=${clips.length}:normalize=0,apad[a]`;
  args.push(
    '-filter_complex', [video, ...delayed, mix].join(';'),
    '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18',
    '-c:a', 'aac', '-b:a', '160k', '-ac', '2',
    '-t', total.toFixed(3), '-movflags', '+faststart', path.resolve(output),
  );
  await runFfmpeg(bin, args, { cwd: workDir });
}
