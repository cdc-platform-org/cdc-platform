// Pure-logic tests for the exam violation evidence helpers (no database, no Azure): severity mapping, the env switches,
// and the image gate that every candidate-uploaded frame must pass before it is stored.
import sharp from 'sharp';
import {
  EVIDENCE_MAX_BYTES,
  EVIDENCE_MAX_EDGE,
  evidenceRetentionDays,
  evidenceSeverity,
  isExamEvidenceEnabled,
} from '../policy';
import { normalizeEvidenceImage } from '../image';
import { EvidenceError } from '../types';

const ENV_KEYS = ['EXAM_EVIDENCE_ENABLED', 'EXAM_EVIDENCE_RETENTION_DAYS'] as const;
const saved: Record<string, string | undefined> = {};
beforeEach(() => ENV_KEYS.forEach((k) => (saved[k] = process.env[k])));
afterEach(() => ENV_KEYS.forEach((k) => (saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]))));

async function jpeg(width: number, height: number, extra: sharp.JpegOptions = {}) {
  return sharp({ create: { width, height, channels: 3, background: { r: 120, g: 90, b: 60 } } })
    .jpeg({ quality: 95, ...extra })
    .toBuffer();
}

describe('evidence severity', () => {
  it('rates other people in frame highest and soft camera/mic signals lowest', () => {
    expect(evidenceSeverity('MULTIPLE_FACES')).toBe('HIGH');
    expect(evidenceSeverity('FACE_MISSING')).toBe('MEDIUM');
    expect(evidenceSeverity('TAB_SWITCH')).toBe('MEDIUM');
    expect(evidenceSeverity('COPY_PASTE')).toBe('MEDIUM');
    expect(evidenceSeverity('FULLSCREEN_EXIT')).toBe('MEDIUM');
    expect(evidenceSeverity('LOOKING_AWAY')).toBe('LOW');
    expect(evidenceSeverity('BACKGROUND_VOICE')).toBe('LOW');
  });
});

describe('evidence switches', () => {
  it('is OFF unless EXAM_EVIDENCE_ENABLED is exactly "true"', () => {
    delete process.env.EXAM_EVIDENCE_ENABLED;
    expect(isExamEvidenceEnabled()).toBe(false);
    process.env.EXAM_EVIDENCE_ENABLED = '1';
    expect(isExamEvidenceEnabled()).toBe(false);
    process.env.EXAM_EVIDENCE_ENABLED = 'true';
    expect(isExamEvidenceEnabled()).toBe(true);
  });

  it('retention defaults to 30 days and clamps nonsense into 1..365', () => {
    delete process.env.EXAM_EVIDENCE_RETENTION_DAYS;
    expect(evidenceRetentionDays()).toBe(30);
    process.env.EXAM_EVIDENCE_RETENTION_DAYS = '90';
    expect(evidenceRetentionDays()).toBe(90);
    process.env.EXAM_EVIDENCE_RETENTION_DAYS = '0';
    expect(evidenceRetentionDays()).toBe(30);
    process.env.EXAM_EVIDENCE_RETENTION_DAYS = 'abc';
    expect(evidenceRetentionDays()).toBe(30);
    process.env.EXAM_EVIDENCE_RETENTION_DAYS = '9999';
    expect(evidenceRetentionDays()).toBe(365);
  });
});

describe('normalizeEvidenceImage', () => {
  it('downsizes a large frame to the maximum edge and stays under the byte cap', async () => {
    const out = await normalizeEvidenceImage(await jpeg(1920, 1080));
    const meta = await sharp(out.buffer).metadata();
    expect(meta.format).toBe('jpeg');
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(EVIDENCE_MAX_EDGE);
    expect(out.buffer.length).toBeLessThanOrEqual(EVIDENCE_MAX_BYTES);
    expect(out.width).toBe(meta.width);
    expect(out.height).toBe(meta.height);
  });

  it('never enlarges a small frame', async () => {
    const out = await normalizeEvidenceImage(await jpeg(320, 240));
    const meta = await sharp(out.buffer).metadata();
    expect(meta.width).toBe(320);
    expect(meta.height).toBe(240);
  });

  it('strips EXIF (location, device) metadata from the stored copy', async () => {
    const withExif = await sharp(await jpeg(400, 300))
      .withExif({ IFD0: { Copyright: 'candidate-private-marker' } })
      .jpeg()
      .toBuffer();
    expect((await sharp(withExif).metadata()).exif).toBeDefined();
    const out = await normalizeEvidenceImage(withExif);
    expect((await sharp(out.buffer).metadata()).exif).toBeUndefined();
    expect(out.buffer.includes(Buffer.from('candidate-private-marker'))).toBe(false);
  });

  it('rejects bytes that are not a JPEG, whatever the client claimed', async () => {
    const png = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(normalizeEvidenceImage(png)).rejects.toMatchObject({ status: 415, code: 'BAD_IMAGE' });
    await expect(normalizeEvidenceImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).rejects.toBeInstanceOf(EvidenceError);
    await expect(normalizeEvidenceImage(Buffer.alloc(0))).rejects.toMatchObject({ status: 400 });
  });

  it('rejects a JPEG header followed by garbage', async () => {
    const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('not really an image'.repeat(20))]);
    await expect(normalizeEvidenceImage(fake)).rejects.toMatchObject({ code: 'BAD_IMAGE' });
  });
});
