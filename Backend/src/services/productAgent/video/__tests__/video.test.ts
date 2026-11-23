// Product preview video: filter-graph timing maths (pure) and a real
// ffmpeg render of a short clip from 3 fixture images, probed afterwards.
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { buildFfmpegArgs, planSlideshow, VIDEO_SIZES } from '../filterGraph';
import { probeVideo, renderPreviewVideo } from '../render';

describe('planSlideshow', () => {
  it('fits 5–7 mockups into 12–15 s with frame-exact clips', () => {
    for (const n of [5, 6, 7]) {
      const p = planSlideshow(n);
      expect(p.totalSeconds).toBeGreaterThanOrEqual(12);
      expect(p.totalSeconds).toBeLessThanOrEqual(15);
      expect(p.offsets).toHaveLength(n - 1);
      expect(Number.isInteger(Math.round(p.clipSeconds * 30 * 1000) / 1000)).toBe(true);
      // Each transition starts one (clip - fade) after the previous one.
      p.offsets.forEach((o, k) => expect(o).toBeCloseTo((k + 1) * (p.clipSeconds - p.fadeSeconds), 2));
    }
  });

  it('handles a single image (no transitions) and rejects none', () => {
    expect(planSlideshow(1)).toMatchObject({ offsets: [], fadeSeconds: 0 });
    expect(() => planSlideshow(0)).toThrow();
  });
});

describe('buildFfmpegArgs', () => {
  it('builds one Ken Burns clip per image and n-1 xfades, H.264 yuv420p faststart, no audio', () => {
    const plan = planSlideshow(6);
    const args = buildFfmpegArgs(['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg', 'f.jpg'], VIDEO_SIZES[1], plan, 'out.mp4');
    const graph = args[args.indexOf('-filter_complex') + 1];
    expect((graph.match(/zoompan=/g) ?? []).length).toBe(6);
    expect((graph.match(/xfade=/g) ?? []).length).toBe(5);
    expect(graph).toContain('s=1080x1350');
    expect(args).toEqual(expect.arrayContaining(['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', '-r', '30']));
    expect(args[args.indexOf('-t') + 1]).toBe(String(plan.totalSeconds));
    expect(args.at(-1)).toBe('out.mp4');
    expect(VIDEO_SIZES.map((s) => `${s.width}x${s.height}`)).toEqual(['1080x1080', '1080x1350']);
  });
});

describe('renderPreviewVideo (real ffmpeg)', () => {
  jest.setTimeout(120_000);

  it('renders a ~3 s 1080x1350 H.264 clip from 3 images', async () => {
    const colours = ['#d94f4f', '#4f8fd9', '#4fd98a'];
    const images = await Promise.all(colours.map((c, i) => sharp({ create: { width: 800 + i * 100, height: 600, channels: 3, background: c } }).png().toBuffer()));
    const { mp4, plan } = await renderPreviewVideo(images, VIDEO_SIZES[1], { targetSeconds: 3 });
    const file = path.join(os.tmpdir(), `cdc-video-test-${Date.now()}.mp4`);
    await fs.writeFile(file, mp4);
    try {
      const probe = await probeVideo(file);
      expect(probe).toMatchObject({ codec: 'h264', pixFmt: 'yuv420p', width: 1080, height: 1350 });
      expect(probe.fps).toBe(30);
      expect(probe.durationSeconds).toBeCloseTo(plan.totalSeconds, 0);
      // faststart: the moov atom comes before mdat.
      expect(mp4.indexOf('moov')).toBeLessThan(mp4.indexOf('mdat'));
    } finally {
      await fs.unlink(file);
    }
  });
});
