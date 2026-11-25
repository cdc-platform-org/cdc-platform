// Brand kit: Georgian + Latin text outlined from bundled fonts (no <text>, no
// tofu), every template's size/format, watermark + brand bar presence, the
// carousel builder's 5-7 same-ratio JPEG slides, and the reel normaliser
// (real ffmpeg: 1080x1920, h264, aac, <= 15 s, hook overlay).
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import sharp from 'sharp';
import { measureText, textLine, wrapText } from '../typography';
import { artworkBox, DEFAULT_SIZES, renderSlide, STORY_SAFE, TemplateId } from '../templates';
import { buildCarouselSlides, cleanTitle, visualInput } from '../product';
import { buildReelArgs, normaliseReel, probeMedia } from '../reel';
import { renderPreviewVideo } from '../../productAgent/video/render';

const style = { family: 'noto-sans-georgian' as const, size: 40, color: '#17332F' };

/** Synthetic room mockup: muted wall, one colourful "artwork" off-centre. */
async function mockup(w = 1448, h = 1086): Promise<Buffer> {
  const art = await sharp({ create: { width: 300, height: 420, channels: 3, background: '#d81b60' } })
    .composite([{ input: Buffer.from('<svg width="300" height="420"><rect x="40" y="60" width="220" height="300" fill="#1e88e5"/></svg>') }])
    .png().toBuffer();
  return sharp({ create: { width: w, height: h, channels: 3, background: '#e8e1d6' } }).composite([{ input: art, left: 560, top: 120 }]).jpeg().toBuffer();
}

const sizes = [
  { label: '2:3', ratio: 1.5, fits: '20×30 სმ' },
  { label: '3:4', ratio: 4 / 3, fits: '30×40 სმ' },
  { label: '4:5', ratio: 1.25, fits: '40×50 სმ' },
];

describe('typography', () => {
  it('outlines Georgian, Latin and the lari sign as paths, never <text>', () => {
    const svg = textLine('ბეჭდვის ზომები — Print sizes 15 ₾', 0, 50, style);
    expect(svg).toContain('<path');
    expect(svg).not.toContain('<text');
    // Every visible character produced an outline (spaces have none).
    expect(svg.match(/<path /g)!.length).toBe('ბეჭდვისზომები—Printsizes15₾'.length);
  });

  it('measures spaces and punctuation from the Latin subset (no collapsed gaps)', () => {
    expect(measureText('ა ბ', style)).toBeGreaterThan(measureText('აბ', style) + 5);
    expect(measureText('ა.', style)).toBeGreaterThan(measureText('ა', style));
  });

  it('wraps to the width and marks cut text with an ellipsis', () => {
    const lines = wrapText('ტროპიკული გეომეტრია სამი ბოტანიკური კედლის პრინტი ციფრული ნაკრები', style, 400, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith('…')).toBe(true);
    for (const l of lines) expect(measureText(l, style)).toBeLessThanOrEqual(400.5);
  });

  it('renders Georgian pixels (not empty, not tofu boxes)', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="80">${textLine('ქართული', 10, 60, { ...style, size: 56 })}</svg>`;
    const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let inked = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 0) inked++;
    const share = inked / (info.width * info.height);
    // Real glyphs ink a few % of the box; tofu rectangles or nothing would not.
    expect(share).toBeGreaterThan(0.02);
    expect(share).toBeLessThan(0.4);
  });
});

describe('templates', () => {
  it.each(['hero', 'mockup', 'detail', 'sizeGuide', 'cta', 'story', 'pin'] as TemplateId[])('%s renders at its size as JPEG with outlined text', async (t) => {
    const img = await mockup();
    const r = await renderSlide(t, { title: 'ტროპიკული გეომეტრია', images: [img, img], priceLabel: '15 ₾', sizes }, 'ka');
    const meta = await sharp(r.buffer).metadata();
    expect(meta).toMatchObject({ width: DEFAULT_SIZES[t].width, height: DEFAULT_SIZES[t].height, format: 'jpeg' });
    expect(r.overlaySvg).toContain('<path');
    expect(r.overlaySvg).not.toContain('<text');
    const stats = await sharp(r.buffer).stats();
    expect(stats.channels[0].stdev).toBeGreaterThan(5); // not a blank canvas
  });

  it('puts a ~10 % watermark on photo slides and a brand bar on hero', async () => {
    const r = await renderSlide('hero', { title: 'Tropical Geometry', images: [await mockup()] }, 'en');
    const wm = r.overlaySvg.match(/data-role="watermark" opacity="([\d.]+)"/);
    expect(Number(wm?.[1])).toBeGreaterThanOrEqual(0.08);
    expect(Number(wm?.[1])).toBeLessThanOrEqual(0.12);
    expect(r.overlaySvg).toContain('data-role="brand-bar"');
  });

  it('draws one proportional frame per print size', async () => {
    const r = await renderSlide('sizeGuide', { title: 't', images: [await mockup()], sizes }, 'en');
    const frames = [...r.overlaySvg.matchAll(/data-role="size-frame" data-ratio="([^"]+)" x="[\d.]+" y="[\d.]+" width="(\d+)" height="(\d+)"/g)];
    expect(frames.map((f) => f[1])).toEqual(['2:3', '3:4', '4:5']);
    for (const [i, f] of frames.entries()) expect(Number(f[3]) / Number(f[2])).toBeCloseTo(sizes[i].ratio, 1);
  });

  it('keeps story content out of the Instagram safe zones', async () => {
    const r = await renderSlide('story', { title: 'ახალი კოლექცია', images: [await mockup()] }, 'ka');
    const ys = [...r.overlaySvg.matchAll(/translate\([\d.-]+ ([\d.]+)\)/g)].map((m) => Number(m[1])).filter((y) => y > 1);
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(STORY_SAFE.top);
    expect(Math.max(...ys)).toBeLessThanOrEqual(1920 - STORY_SAFE.bottom);
  });

  it('reel overlays are transparent PNGs', async () => {
    const r = await renderSlide('reelHook', { title: 't', images: [], hook: 'სამი პრინტი ერთ ნაკრებში' }, 'ka');
    const meta = await sharp(r.buffer).metadata();
    expect(meta).toMatchObject({ format: 'png', width: 1080, height: 1920, hasAlpha: true });
  });

  it('finds the colourful artwork inside a muted room mockup', async () => {
    const box = await artworkBox(await mockup());
    expect(box.x).toBeGreaterThan(0.3);
    expect(box.x + box.w).toBeLessThan(0.7);
    expect(box.y).toBeLessThan(0.2);
  });
});

describe('carousel builder', () => {
  const product = { id: 'p1', title: 'CDC Studio — ტროპიკული გეომეტრია | ციფრული PDF', titleEn: 'CDC Studio — Tropical Geometry | Digital PDF', price: 1500, category: 'wall-art', imageUrl: 'x', previewImages: [], etsyListingId: null };

  it('cleans studio titles and prices KA visuals in lari only', () => {
    expect(cleanTitle(product.title)).toBe('ტროპიკული გეომეტრია');
    expect(visualInput(product, 'ka')).toMatchObject({ title: 'ტროპიკული გეომეტრია', priceLabel: '15 ₾', ctaLabel: 'CDC მაღაზია' });
    expect(visualInput(product, 'en').priceLabel).toBeUndefined();
    expect(visualInput(product, 'en').sizes!.map((s) => s.label)).toEqual(['2:3', '3:4', '4:5', 'A (ISO)', '11:14']);
  });

  it.each([1, 3, 7])('builds 5-7 JPEG slides of the same 4:5 size from %i image(s), CTA last', async (n) => {
    const img = await mockup();
    const slides = await buildCarouselSlides(Array(n).fill(img), visualInput(product, 'ka'), 'ka');
    expect(slides.length).toBeGreaterThanOrEqual(5);
    expect(slides.length).toBeLessThanOrEqual(7);
    for (const s of slides) expect(await sharp(s.buffer).metadata()).toMatchObject({ width: 1080, height: 1350, format: 'jpeg' });
    expect(slides[slides.length - 1].overlaySvg).toContain('data-role="cta-button"');
  }, 60_000);
});

describe('reel normaliser', () => {
  it('builds Reels-safe args: 9:16 pad, 30 fps, silent AAC when the source has none, faststart, 15 s cap', () => {
    const args = buildReelArgs({ input: 'in.mp4', output: 'out.mp4', hasAudio: false, hookPng: 'h.png', framePng: 'f.png' });
    const filter = args[args.indexOf('-filter_complex') + 1];
    expect(filter).toContain('pad=1080:1920');
    expect(filter).toContain('fade=t=out');
    expect(args).toEqual(expect.arrayContaining(['anullsrc=channel_layout=stereo:sample_rate=44100', '1:a:0', 'libx264', 'aac', 'yuv420p', '+faststart', '-shortest']));
    expect(args[args.lastIndexOf('-t') + 1]).toBe('15');
    expect(buildReelArgs({ input: 'in.mp4', output: 'o.mp4', hasAudio: true })).toContain('0:a:0');
  });

  it('turns the studio 1080x1350 silent preview into 1080x1920 H.264 + AAC <= 15 s', async () => {
    const img = await mockup(1080, 1350);
    const { mp4: preview } = await renderPreviewVideo([img, img], { id: 'portrait', width: 1080, height: 1350 }, { targetSeconds: 4, timeoutMs: 120_000 });
    const hookPng = (await renderSlide('reelHook', { title: 't', images: [], hook: 'სამი პრინტი' }, 'ka')).buffer;
    const framePng = (await renderSlide('reelFrame', { title: 't', images: [] }, 'ka')).buffer;
    const { mp4, probe } = await normaliseReel(preview, { hookPng, framePng });
    expect(probe).toMatchObject({ videoCodec: 'h264', width: 1080, height: 1920, pixFmt: 'yuv420p', audioCodec: 'aac' });
    expect(probe.fps).toBe(30);
    expect(probe.durationSeconds).toBeLessThanOrEqual(15);
    expect(probe.durationSeconds).toBeGreaterThan(3.5);
    // Independent re-probe of the written bytes.
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'reel-test-'));
    try {
      const f = path.join(dir, 'r.mp4');
      await fs.writeFile(f, mp4);
      expect((await probeMedia(f)).audioCodec).toBe('aac');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }, 240_000);

  it('caps a long source at 15 s', async () => {
    const img = await mockup(1080, 1350);
    const { mp4: preview } = await renderPreviewVideo([img, img, img], { id: 'portrait', width: 1080, height: 1350 }, { targetSeconds: 18, timeoutMs: 180_000 });
    const { probe } = await normaliseReel(preview);
    expect(probe.durationSeconds).toBeLessThanOrEqual(15.05);
  }, 240_000);
});
