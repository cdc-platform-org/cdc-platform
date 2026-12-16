/** bannerLocalize: only our own storage is fetched; the English banner is drawn from the Georgian one and keeps its shape. */
jest.mock('../azureImageService', () => ({ isAzureImageConfigured: jest.fn(() => true), generateImage: jest.fn() }));
jest.mock('../../integrations/imageStorage', () => ({ uploadImage: jest.fn(async () => 'https://cdn.test/banners-en/x.png') }));
jest.mock('../../content/translateFields', () => ({ translateFields: jest.fn(async () => ({ title: 'Learn AI' })) }));
jest.mock('../../../utils/env', () => ({ BACKEND_URL: 'http://localhost:4000', BUNNY_CDN_URL: 'https://cdn.test' }));

import sharp from 'sharp';
import { generateImage, isAzureImageConfigured } from '../azureImageService';
import { uploadImage } from '../../integrations/imageStorage';
import { translateFields } from '../../content/translateFields';
import { BannerLocalizeError, localizeBannerToEnglish, pickEditSize, resolveManagedImageUrl } from '../bannerLocalize';

const gen = generateImage as jest.Mock;
let source: Buffer;
let generated: Buffer;
beforeAll(async () => {
  source = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#336' } }).png().toBuffer();
  generated = await sharp({ create: { width: 1536, height: 1024, channels: 3, background: '#363' } }).png().toBuffer();
});
beforeEach(() => {
  jest.clearAllMocks();
  (isAzureImageConfigured as jest.Mock).mockReturnValue(true);
  gen.mockResolvedValue({ success: true, buffer: generated, mimeType: 'image/png' });
  global.fetch = jest.fn(async () => new Response(source, { status: 200 })) as any;
});

describe('resolveManagedImageUrl', () => {
  it('accepts our CDN and our /uploads, nothing else', () => {
    expect(resolveManagedImageUrl('https://cdn.test/a/b.webp')).toBe('https://cdn.test/a/b.webp');
    expect(resolveManagedImageUrl('/uploads/x/y.png')).toBe('http://localhost:4000/uploads/x/y.png');
    for (const bad of ['https://evil.test/a.png', 'http://169.254.169.254/latest', 'https://cdn.test.evil.test/a.png', 'https://cdn.test/../x', 'https://cdn.test@evil.test/a', 'https://cdn.test/a.png?x=1', 'file:///etc/passwd', '']) {
      expect(resolveManagedImageUrl(bad)).toBeNull();
    }
  });
});

describe('pickEditSize', () => {
  it('follows the source shape', () => {
    expect(pickEditSize(1600, 1000)).toBe('1536x1024');
    expect(pickEditSize(1000, 1000)).toBe('1024x1024');
    expect(pickEditSize(800, 1200)).toBe('1024x1536');
  });
});

describe('localizeBannerToEnglish', () => {
  it('refuses a foreign URL without fetching or paying for an image', async () => {
    await expect(localizeBannerToEnglish('https://evil.test/a.png')).rejects.toMatchObject({ status: 400 });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(gen).not.toHaveBeenCalled();
  });

  it('uses the Georgian banner as reference, dictates the translated text and keeps the source ratio', async () => {
    const out = await localizeBannerToEnglish('https://cdn.test/ka.png', { title: 'ისწავლე AI' });
    const call = gen.mock.calls[0][0];
    expect(call.referenceImages).toHaveLength(1);
    expect(call.size).toBe('1536x1024');
    expect(call.prompt).toContain('"Learn AI"');
    const stored = (uploadImage as jest.Mock).mock.calls[0][0];
    const meta = await sharp(stored.buffer).metadata();
    expect(meta.width! / meta.height!).toBeCloseTo(1.6, 1);
    expect(out).toEqual({ url: 'https://cdn.test/banners-en/x.png', texts: { title: 'Learn AI' } });
  });

  it('still works when the text translation fails (the model translates from the pixels)', async () => {
    (translateFields as jest.Mock).mockRejectedValueOnce(new Error('down'));
    await localizeBannerToEnglish('https://cdn.test/ka.png', { title: 'ისწავლე' });
    expect(gen.mock.calls[0][0].prompt).toContain('Translate every piece of Georgian text');
  });

  it('reports a missing image service and a failed edit as errors, never a stored image', async () => {
    (isAzureImageConfigured as jest.Mock).mockReturnValue(false);
    await expect(localizeBannerToEnglish('https://cdn.test/ka.png')).rejects.toMatchObject({ status: 503 });
    (isAzureImageConfigured as jest.Mock).mockReturnValue(true);
    gen.mockResolvedValue({ success: false, errorClassification: 'CONTENT_FILTER', httpStatus: 400, safeErrorMessage: 'x' });
    await expect(localizeBannerToEnglish('https://cdn.test/ka.png')).rejects.toBeInstanceOf(BannerLocalizeError);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('rejects a source that is not an image', async () => {
    global.fetch = jest.fn(async () => new Response(Buffer.from('<html>'), { status: 200 })) as any;
    await expect(localizeBannerToEnglish('https://cdn.test/ka.png')).rejects.toMatchObject({ status: 422 });
  });
});
