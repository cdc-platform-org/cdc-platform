/**
 * Product preview video — the ffmpeg filter graph: one Ken Burns clip per
 * mockup image (zoompan, alternating zoom-in / zoom-out and pan direction),
 * joined with xfade cross-fades, H.264 yuv420p output.
 * Exports: VideoSize, VIDEO_SIZES, SlideshowPlan, planSlideshow, buildFfmpegArgs.
 *
 * Pure functions (no I/O) so the timing maths is unit-tested; the renderer
 * (./render.ts) only writes the inputs and spawns ffmpeg with these args.
 */
export interface VideoSize {
  id: 'square' | 'portrait';
  width: number;
  height: number;
}

export const VIDEO_SIZES: VideoSize[] = [
  { id: 'square', width: 1080, height: 1080 },
  { id: 'portrait', width: 1080, height: 1350 },
];

export interface SlideshowPlan {
  images: number;
  fps: number;
  clipSeconds: number; // length of each image's clip, incl. its fade overlap
  fadeSeconds: number;
  totalSeconds: number;
  offsets: number[]; // xfade offset of each transition, seconds
}

/**
 * Clip and fade lengths so the whole video lasts `targetSeconds` (12–15 s
 * for 5–7 mockups): total = n·clip − (n−1)·fade.
 */
export function planSlideshow(images: number, opts: { targetSeconds?: number; fadeSeconds?: number; fps?: number } = {}): SlideshowPlan {
  if (images < 1) throw new Error('A preview video needs at least one image.');
  const fps = opts.fps ?? 30;
  const fade = images > 1 ? (opts.fadeSeconds ?? 0.6) : 0;
  const target = opts.targetSeconds ?? 13.5;
  // Round clips to whole frames so offsets stay frame-exact.
  const clip = Math.round(((target + (images - 1) * fade) / images) * fps) / fps;
  const offsets: number[] = [];
  for (let k = 1; k < images; k++) offsets.push(Math.round((k * clip - k * fade) * 1000) / 1000);
  const totalSeconds = Math.round((images * clip - (images - 1) * fade) * 1000) / 1000;
  return { images, fps, clipSeconds: clip, fadeSeconds: fade, totalSeconds, offsets };
}

/** Full ffmpeg argument list: inputs are pre-sized JPEGs (1.25× the frame), output path last. */
export function buildFfmpegArgs(inputs: string[], size: VideoSize, plan: SlideshowPlan, output: string): string[] {
  const { width: W, height: H } = size;
  const frames = Math.round(plan.clipSeconds * plan.fps);
  const parts: string[] = [];
  inputs.forEach((_, i) => {
    const zoomIn = i % 2 === 0;
    // Zoom 1.00 → 1.12 (or back), panning towards a different corner per clip.
    const z = zoomIn ? `min(1+0.12*on/${frames},1.12)` : `max(1.12-0.12*on/${frames},1.0)`;
    const x = i % 3 === 0 ? `iw/2-(iw/zoom/2)` : i % 3 === 1 ? `(iw-iw/zoom)*on/${frames}` : `(iw-iw/zoom)*(1-on/${frames})`;
    const y = i % 2 === 0 ? `ih/2-(ih/zoom/2)` : `(ih-ih/zoom)*on/${frames}`;
    parts.push(
      `[${i}:v]scale=${Math.round(W * 1.25)}:${Math.round(H * 1.25)}:force_original_aspect_ratio=increase,crop=${Math.round(W * 1.25)}:${Math.round(H * 1.25)},` +
        `zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${W}x${H}:fps=${plan.fps},setsar=1,format=yuv420p[v${i}]`
    );
  });
  let last = 'v0';
  plan.offsets.forEach((offset, k) => {
    const out = k === plan.offsets.length - 1 ? 'vout' : `x${k + 1}`;
    parts.push(`[${last}][v${k + 1}]xfade=transition=fade:duration=${plan.fadeSeconds}:offset=${offset}[${out}]`);
    last = out;
  });
  const outLabel = plan.offsets.length ? 'vout' : 'v0';
  return [
    '-y',
    '-hide_banner',
    '-loglevel', 'error',
    ...inputs.flatMap((f) => ['-i', f]),
    '-filter_complex', parts.join(';'),
    '-map', `[${outLabel}]`,
    '-an',
    // Low priority next to the API: never take every core.
    '-threads', '2',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '22',
    '-pix_fmt', 'yuv420p',
    '-r', String(plan.fps),
    '-t', String(plan.totalSeconds),
    '-movflags', '+faststart',
    output,
  ];
}
