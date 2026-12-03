// Secret token (shape, uniqueness, NTAG213 URL budget) and portrait processing (square crop, 300x300 vCard JPEG).
import sharp from 'sharp';
import { NFC_URL_MAX_BYTES, buildNfcUrl, generateSecretToken, getNfcBaseUrl, normalizeToken } from '../token';
import { CARD_PHOTO_DISPLAY_PX, CARD_PHOTO_VCARD_PX, UnsupportedPhotoError, processCardPhoto } from '../photo';

describe('secret token', () => {
  it('is "ia-" + 12 characters from the unambiguous alphabet', () => {
    for (let i = 0; i < 200; i += 1) expect(generateSecretToken()).toMatch(/^ia-[a-hj-km-np-z2-9]{12}$/);
  });

  it('does not repeat across many draws', () => {
    const seen = new Set(Array.from({ length: 3000 }, () => generateSecretToken()));
    expect(seen.size).toBe(3000);
  });

  it('keeps https://cdc.org.ge/c/<token> under the 45-byte NFC budget', () => {
    const previous = { base: process.env.NFC_CARD_BASE_URL, front: process.env.FRONTEND_URL };
    delete process.env.NFC_CARD_BASE_URL;
    delete process.env.FRONTEND_URL;
    try {
      const url = buildNfcUrl(generateSecretToken());
      expect(url.startsWith('https://cdc.org.ge/c/ia-')).toBe(true);
      expect(Buffer.byteLength(url)).toBeLessThan(NFC_URL_MAX_BYTES);
    } finally {
      if (previous.base !== undefined) process.env.NFC_CARD_BASE_URL = previous.base;
      if (previous.front !== undefined) process.env.FRONTEND_URL = previous.front;
    }
  });

  it('takes the base URL from NFC_CARD_BASE_URL, then FRONTEND_URL, without a trailing slash', () => {
    const previous = { base: process.env.NFC_CARD_BASE_URL, front: process.env.FRONTEND_URL };
    try {
      process.env.FRONTEND_URL = 'http://localhost:3000/';
      delete process.env.NFC_CARD_BASE_URL;
      expect(getNfcBaseUrl()).toBe('http://localhost:3000');
      process.env.NFC_CARD_BASE_URL = 'https://cdc.org.ge//';
      expect(getNfcBaseUrl()).toBe('https://cdc.org.ge');
    } finally {
      if (previous.base === undefined) delete process.env.NFC_CARD_BASE_URL;
      else process.env.NFC_CARD_BASE_URL = previous.base;
      if (previous.front === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous.front;
    }
  });

  it('rejects junk before it can reach the database', () => {
    expect(normalizeToken('IA-ABCD2345')).toBe('ia-abcd2345');
    expect(normalizeToken(' ia-abcd2345 ')).toBe('ia-abcd2345');
    for (const bad of ['', 'ia', 'a'.repeat(41), 'ia-abc/../x', 'ia-abc d', "ia-abc'--", undefined, 42, ['ia-abcd2345']]) {
      expect(normalizeToken(bad)).toBeNull();
    }
  });
});

describe('processCardPhoto', () => {
  it('crops any picture to a 640 px square WebP and a 300 px square JPEG', async () => {
    const landscape = await sharp({ create: { width: 1200, height: 700, channels: 3, background: '#3355aa' } }).png().toBuffer();
    const { display, vcardJpeg } = await processCardPhoto(landscape);
    const displayMeta = await sharp(display).metadata();
    const vcardMeta = await sharp(vcardJpeg).metadata();
    expect([displayMeta.format, displayMeta.width, displayMeta.height]).toEqual(['webp', CARD_PHOTO_DISPLAY_PX, CARD_PHOTO_DISPLAY_PX]);
    expect([vcardMeta.format, vcardMeta.width, vcardMeta.height]).toEqual(['jpeg', CARD_PHOTO_VCARD_PX, CARD_PHOTO_VCARD_PX]);
    expect(vcardJpeg.length).toBeLessThan(60_000); // stays small enough for a vCard
  });

  it('puts a transparent PNG on white for the vCard (JPEG has no alpha)', async () => {
    const clear = await sharp({ create: { width: 400, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const { vcardJpeg } = await processCardPhoto(clear);
    const { data } = await sharp(vcardJpeg).raw().toBuffer({ resolveWithObject: true });
    expect(data[0]).toBeGreaterThan(240);
    expect(data[1]).toBeGreaterThan(240);
    expect(data[2]).toBeGreaterThan(240);
  });

  it('decides by the real format: SVG and GIF bytes are refused whatever they were declared as', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300"/></svg>');
    await expect(processCardPhoto(svg)).rejects.toBeInstanceOf(UnsupportedPhotoError);
    const gif = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#445566' } }).gif().toBuffer();
    await expect(processCardPhoto(gif)).rejects.toBeInstanceOf(UnsupportedPhotoError);
    const jpeg = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#445566' } }).jpeg().toBuffer();
    await expect(processCardPhoto(jpeg)).resolves.toBeDefined();
  });

  it('throws on bytes that are not an image', async () => {
    await expect(processCardPhoto(Buffer.from('not an image at all'))).rejects.toThrow();
  });
});
