/**
 * Photos -> PDF builder (services/qrUploads/imagesToPdf.ts), no HTTP and no database: one page per photo in order, page shape =
 * photo shape (no stretching), EXIF orientation applied, photo metadata dropped, a broken photo named by its index, title cleaning.
 * The HTTP side (tiers, counts, storage) is in routes/__tests__/qrImagesToPdf.test.ts.
 */
import sharp from 'sharp';
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from 'pdf-lib';
import { acquirePdfBuildSlot, buildPdfFromImages, cleanPdfTitle, PDF_MAX_PARALLEL_BUILDS, PDF_MAX_WAITING_BUILDS, PdfImageError } from '../imagesToPdf';

const solid = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: '#2266aa' } });
const ratio = (size: { width: number; height: number }) => Math.round((size.width / size.height) * 100) / 100;
/** Pixel size of every image embedded in the PDF (the image XObjects' /Width and /Height). */
const embeddedImageSizes = (pdf: PDFDocument) => pdf.context.enumerateIndirectObjects()
  .map(([, obj]) => obj)
  .filter((obj): obj is PDFRawStream => obj instanceof PDFRawStream && obj.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'))
  .map((img) => [img.dict.get(PDFName.of('Width')), img.dict.get(PDFName.of('Height'))].map((n) => (n as PDFNumber).asNumber()));

describe('buildPdfFromImages', () => {
  it('makes one page per photo, in order, each page the shape of its photo', async () => {
    const photos = [await solid(400, 200).png().toBuffer(), await solid(200, 400).jpeg().toBuffer(), await solid(300, 300).webp().toBuffer()];
    const pdf = await PDFDocument.load(await buildPdfFromImages(photos));
    expect(pdf.getPageCount()).toBe(3);
    expect(pdf.getPages().map((p) => ratio(p.getSize()))).toEqual([2, 0.5, 1]);
    // The long edge is A4's (842 pt) on every page.
    for (const page of pdf.getPages()) expect(Math.max(page.getWidth(), page.getHeight())).toBeCloseTo(842, 0);
  });

  it('turns a photo by its EXIF orientation and drops the photo metadata', async () => {
    // 400x200 pixels stored, EXIF says "rotate 90°": the photo is really portrait.
    const sideways = await solid(400, 200).jpeg().withMetadata({ orientation: 6, exif: { IFD0: { Copyright: 'secret-camera-owner' } } }).toBuffer();
    expect(sideways.includes(Buffer.from('secret-camera-owner'))).toBe(true);
    const bytes = await buildPdfFromImages([sideways]);
    const page = (await PDFDocument.load(bytes)).getPage(0);
    expect(page.getWidth()).toBeLessThan(page.getHeight());
    expect(bytes.includes(Buffer.from('secret-camera-owner'))).toBe(false);
    expect(bytes.includes(Buffer.from('Exif'))).toBe(false);
  });

  it('keeps a big photo small: at most 1600 px on the long edge, a small one is not enlarged', async () => {
    const noisy = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#808080', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).jpeg({ quality: 95 }).toBuffer();
    const big = await noisy(4000, 3000);
    const bytes = await buildPdfFromImages([big, await noisy(300, 200)]);
    expect(bytes.length).toBeLessThan(big.length / 3);
    const pdf = await PDFDocument.load(bytes);
    expect(embeddedImageSizes(pdf)).toEqual([[1600, 1200], [300, 200]]);
    expect(ratio(pdf.getPage(0).getSize())).toBe(1.33);
  });

  it('refuses a picture above 50 megapixels (decompression bomb) without decoding it', async () => {
    const huge = await sharp({ create: { width: 10000, height: 5001, channels: 3, background: '#000000' } }).png({ compressionLevel: 9 }).toBuffer();
    expect(huge.length).toBeLessThan(1024 * 1024); // small file, huge canvas
    await expect(buildPdfFromImages([huge])).rejects.toBeInstanceOf(PdfImageError);
  });

  it('names the broken photo by its position', async () => {
    const fakePng = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
    const good = await solid(10, 10).png().toBuffer();
    await expect(buildPdfFromImages([good, fakePng])).rejects.toEqual(expect.objectContaining({ name: 'PdfImageError', index: 1 }));
    await expect(buildPdfFromImages([fakePng])).rejects.toBeInstanceOf(PdfImageError);
  });

  it('sets the document title (Georgian included) or a neutral default', async () => {
    const photo = await solid(10, 10).png().toBuffer();
    expect((await PDFDocument.load(await buildPdfFromImages([photo], { title: 'მენიუ 2026' }))).getTitle()).toBe('მენიუ 2026');
    expect((await PDFDocument.load(await buildPdfFromImages([photo]))).getTitle()).toBe('CDC PDF');
  });
});

describe('cleanPdfTitle', () => {
  it('trims, collapses spaces and drops control and direction-override characters', () => {
    expect(cleanPdfTitle('  მენიუ\u0000\n  2026\u202E ')).toBe('მენიუ 2026');
  });

  it('returns null for nothing usable', () => {
    for (const raw of [undefined, null, 42, '', '   ', '\u0001\u0002']) expect(cleanPdfTitle(raw)).toBeNull();
  });

  it('keeps at most 120 characters, counting a Georgian letter as one', () => {
    const title = cleanPdfTitle('ა'.repeat(200))!;
    expect(Array.from(title)).toHaveLength(120);
  });
});

describe('acquirePdfBuildSlot (process-wide build limit)', () => {
  it(`runs at most ${PDF_MAX_PARALLEL_BUILDS} builds, queues the next ones, refuses beyond ${PDF_MAX_WAITING_BUILDS} waiting`, async () => {
    const running = await Promise.all(Array.from({ length: PDF_MAX_PARALLEL_BUILDS }, () => acquirePdfBuildSlot()));
    expect(running.every(Boolean)).toBe(true);
    let started = 0;
    const queued = Array.from({ length: PDF_MAX_WAITING_BUILDS }, () => acquirePdfBuildSlot().then((release) => { started++; return release; }));
    await new Promise((r) => setImmediate(r));
    expect(started).toBe(0);
    expect(await acquirePdfBuildSlot()).toBeNull();
    // Giving a slot back starts exactly one waiting build; a second call of the same release does nothing.
    running[0]!();
    running[0]!();
    await new Promise((r) => setImmediate(r));
    expect(started).toBe(1);
    // Drain: every build that starts gives its slot straight back, so the whole queue runs through.
    queued.forEach((p) => void p.then((release) => release!()));
    running[1]!();
    await Promise.all(queued);
    await new Promise((r) => setImmediate(r));
    expect(started).toBe(PDF_MAX_WAITING_BUILDS);
    // Back to empty: the full number of slots is free again without waiting.
    const fresh = await Promise.all(Array.from({ length: PDF_MAX_PARALLEL_BUILDS }, () => acquirePdfBuildSlot()));
    expect(fresh.every(Boolean)).toBe(true);
    fresh.forEach((release) => release!());
  });
});
