import sharp from 'sharp';
import { optimizeBookIllustration, withTimeout, BOOK_IMAGE_MAX_EDGE } from '../bookImageOptimizer';
import { bookGenerationTiming } from '../bookFinalGenerationService';

describe('optimizeBookIllustration', () => {
  it('turns a big PNG into a small bounded WebP without metadata', async () => {
    // Soft, painting-like picture (blurred noise): big as PNG, tiny as WebP.
    const png = await sharp({ create: { width: 2400, height: 2400, channels: 3, background: { r: 128, g: 128, b: 128 }, noise: { type: 'gaussian', mean: 128, sigma: 40 } } })
      .blur(6)
      .withMetadata({ exif: { IFD0: { Copyright: 'x' } } })
      .png()
      .toBuffer();
    const out = await optimizeBookIllustration(png, 'image/png');
    const meta = await sharp(out.buffer).metadata();
    expect(out.mimeType).toBe('image/webp');
    expect(meta.format).toBe('webp');
    expect(Math.max(meta.width!, meta.height!)).toBeLessThanOrEqual(BOOK_IMAGE_MAX_EDGE);
    expect(meta.exif).toBeUndefined();
    expect(out.buffer.length).toBeLessThan(png.length / 2);
  });

  it('keeps the original bytes when the input cannot be decoded', async () => {
    const junk = Buffer.from('not an image');
    const out = await optimizeBookIllustration(junk, 'image/png');
    expect(out.optimized).toBe(false);
    expect(out.buffer).toBe(junk);
  });
});

describe('withTimeout', () => {
  it('rejects a call that never answers', async () => {
    await expect(withTimeout(new Promise(() => {}), 20, 'x')).rejects.toThrow(/timed out/);
  });
  it('passes through a fast result', async () => {
    await expect(withTimeout(Promise.resolve(5), 1000, 'x')).resolves.toBe(5);
  });
});

describe('page retry back-off', () => {
  it('grows exponentially, is longer after a rate limit and honours Retry-After', () => {
    const d = bookGenerationTiming.pageRetryDelayMs;
    expect(d(null, 1)).toBe(5_000);
    expect(d(null, 2)).toBe(10_000);
    expect(d('QUOTA_OR_RATE_LIMIT', 2)).toBe(60_000);
    expect(d(null, 1, 45_000)).toBe(45_000);
    expect(d('QUOTA_OR_RATE_LIMIT', 20)).toBe(240_000);
  });
});
