// uploadImageWithSize reports what was actually stored: a photo is downscaled and re-encoded to WebP, so the QR generator's storage
// quota and per-open traffic count (routes/qrUploads.ts) must use these bytes, not the upload's. Bunny is mocked; no network.
import sharp from 'sharp';
import { uploadImageWithSize } from '../imageStorage';
import { uploadToBunnyStorage } from '../bunnyStorage';

jest.mock('../bunnyStorage', () => ({
  isBunnyStorageConfigured: () => true,
  uploadToBunnyStorage: jest.fn(async (p: { folderName: string; filename: string }) => `https://cdn.test/${p.folderName}/${p.filename}`),
  deleteBunnyStorageUrlIfManaged: jest.fn(),
}));

describe('uploadImageWithSize', () => {
  it('returns the stored WebP size of a large photo, smaller than the upload', async () => {
    const png = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#336699' } })
      .composite([{ input: Buffer.from(`<svg width="3000" height="2000"><text x="10" y="200" font-size="180">noise 123456789</text></svg>`), top: 0, left: 0 }])
      .png({ compressionLevel: 0 })
      .toBuffer();
    const stored = await uploadImageWithSize({ buffer: png, mimetype: 'image/png', folderName: 'qr-uploads', filename: 'image-1.png' });
    expect(stored.mimetype).toBe('image/webp');
    expect(stored.url).toMatch(/\/qr-uploads\/image-1\.webp$/);
    expect(stored.bytes).toBeGreaterThan(0);
    expect(stored.bytes).toBeLessThan(png.length);
    const sent = (uploadToBunnyStorage as jest.Mock).mock.calls[0][0] as { buffer: Buffer };
    expect(stored.bytes).toBe(sent.buffer.length);
  });

  it('returns a document byte for byte', async () => {
    const pdf = Buffer.from('%PDF-1.7\n' + 'x'.repeat(500));
    const stored = await uploadImageWithSize({ buffer: pdf, mimetype: 'application/pdf', folderName: 'qr-uploads', filename: 'doc.pdf' });
    expect(stored).toMatchObject({ bytes: pdf.length, mimetype: 'application/pdf' });
  });
});
