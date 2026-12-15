import { aiaBannerSchema } from '../aiaBannerSchema';
import { sniffImageMime, sniffVideoMime } from '../../storage/mediaSniff';

const slot = { imageUrl: 'https://cdn.example.com/a.webp', showText: false, title: '', slogan: '' };
const valid = { schemaVersion: 1, ka: slot, en: { ...slot, imageUrl: '' } };

describe('aiaBannerSchema', () => {
  it('accepts two slots, one of them empty', () => { expect(aiaBannerSchema.safeParse(valid).success).toBe(true); });
  it('accepts a site-relative image path', () => {
    expect(aiaBannerSchema.safeParse({ ...valid, en: { ...slot, imageUrl: '/uploads/x.png' } }).success).toBe(true);
  });
  it.each(['javascript:alert(1)', 'data:image/png;base64,AAAA', 'http://insecure.example.com/a.png', '//evil.example.com/a.png', 'https://x.com/a b.png'])(
    'rejects the image URL %s', (imageUrl) => { expect(aiaBannerSchema.safeParse({ ...valid, ka: { ...slot, imageUrl } }).success).toBe(false); },
  );
  it('rejects unknown keys and overlong text', () => {
    expect(aiaBannerSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
    expect(aiaBannerSchema.safeParse({ ...valid, ka: { ...slot, title: 'x'.repeat(121) } }).success).toBe(false);
  });
});

describe('media sniffing', () => {
  it('recognises PNG, JPEG and WebP from bytes', () => {
    expect(sniffImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBe('image/png');
    expect(sniffImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageMime(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
  });
  it('rejects scripts and SVG posing as an image', () => {
    expect(sniffImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(sniffImageMime(Buffer.from('<html><script>alert(1)</script>'))).toBeNull();
  });
  it('recognises MP4 and WebM and rejects everything else', () => {
    expect(sniffVideoMime(Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42')]))).toBe('video/mp4');
    expect(sniffVideoMime(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f]))).toBe('video/webm');
    expect(sniffVideoMime(Buffer.from('not a video at all'))).toBeNull();
  });
});
