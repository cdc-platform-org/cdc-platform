/**
 * NFC business cards, end to end over HTTP against the real test Postgres (see test/setupEnv.ts):
 * the admin manager (auth tiers, validation, create / update / switch off / rotate token / photo / QR / delete)
 * and the public unlisted API (card data, tap counter, vCard). Image storage is mocked; nothing here calls an AI model.
 */
import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import adminNfcCardRoutes from '../admin/adminNfcCards';
import publicNfcCardRoutes from '../publicNfcCards';
import { deleteManagedImage, uploadImage } from '../../services/integrations/imageStorage';

jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImage: jest.fn(async () => 'https://cdn.test/nfc-cards/portrait.webp'),
  deleteManagedImage: jest.fn(async () => undefined),
}));

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let superAdmin: User;
let moderator: User;
let student: User;
const createdCardIds: string[] = [];

const bearer = (user: User) => ({ Authorization: `Bearer ${jwt.sign({ userId: user.id, role: 'Student', email: user.email }, JWT_SECRET, { algorithm: 'HS256' })}` });
const admin = (user: User = superAdmin) => ({ ...bearer(user), 'Content-Type': 'application/json' });
const api = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, init);
const json = async (res: Response) => (await res.json()) as any;

const validBody = {
  fullName: 'Test Cardholder',
  jobTitle: 'Head of Testing',
  email: 'holder@cdc.test',
  phone: '+995 599 12 34 56',
  websiteUrl: 'https://www.cdc.org.ge/en',
  socialLinks: [{ kind: 'linkedin', url: 'https://www.linkedin.com/in/test-holder/' }],
};

async function createCard(body: Record<string, unknown> = validBody) {
  const res = await api('/api/admin/nfc-cards', { method: 'POST', headers: admin(), body: JSON.stringify(body) });
  expect(res.status).toBe(201);
  const card = (await json(res)).data;
  createdCardIds.push(card.id);
  return card as { id: string; secretToken: string; nfcUrl: string; [k: string]: any };
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/public/nfc-cards', publicNfcCardRoutes);
  app.use('/api/admin/nfc-cards', adminNfcCardRoutes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.status || 500).json({ message: error.message });
  app.use(errors);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  superAdmin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
  moderator = await createUser({ adminRole: 'MODERATOR' });
  student = await createUser({});
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await prisma.nfcBusinessCard.deleteMany({ where: { id: { in: createdCardIds } } });
  const userIds = [superAdmin.id, moderator.id, student.id];
  await prisma.auditLog.deleteMany({ where: { performedById: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.$disconnect();
});

beforeEach(() => jest.clearAllMocks());

describe('admin API: who may use it', () => {
  it('refuses anonymous callers (401), plain users and moderators (403)', async () => {
    expect((await api('/api/admin/nfc-cards')).status).toBe(401);
    expect((await api('/api/admin/nfc-cards', { headers: admin(student) })).status).toBe(403);
    expect((await api('/api/admin/nfc-cards', { headers: admin(moderator) })).status).toBe(403);
    expect((await api('/api/admin/nfc-cards', { method: 'POST', headers: admin(moderator), body: JSON.stringify(validBody) })).status).toBe(403);
    expect((await api('/api/admin/nfc-cards/some-id/rotate-token', { method: 'POST', headers: admin(student) })).status).toBe(403);
  });
});

describe('admin API: create, validate, update', () => {
  it('rejects invalid bodies with 400', async () => {
    const attempts: Record<string, unknown>[] = [
      {},
      { ...validBody, fullName: 'x' },
      { ...validBody, email: 'not-an-email' },
      { ...validBody, phone: 'call me' },
      { ...validBody, websiteUrl: 'javascript:alert(1)' },
      { ...validBody, theme: 'rainbow' },
      { ...validBody, socialLinks: [{ kind: 'facebook', url: 'javascript:alert(1)' }] },
      { ...validBody, socialLinks: [{ kind: 'myspace', url: 'https://example.org' }] },
      { ...validBody, socialLinks: Array.from({ length: 13 }, () => ({ kind: 'custom', url: 'https://example.org' })) },
    ];
    for (const body of attempts) {
      const res = await api('/api/admin/nfc-cards', { method: 'POST', headers: admin(), body: JSON.stringify(body) });
      expect(res.status).toBe(400);
    }
  });

  it('creates a card with a generated short token, defaults and a ready NFC link', async () => {
    const card = await createCard();
    expect(card.secretToken).toMatch(/^ia-[a-hj-km-np-z2-9]{12}$/);
    expect(card.nfcUrl.endsWith(`/c/${card.secretToken}`)).toBe(true);
    expect(card).toMatchObject({ isActive: true, theme: 'cdc-neon', organization: 'Center of Digital Careers (CDC)', tapCount: 0, contactSaveCount: 0, avatarUrl: null });
    expect(card.socialLinks).toHaveLength(1);
    expect(card.socialLinks[0]).toMatchObject({ kind: 'linkedin', order: 0 });
    expect(typeof card.socialLinks[0].id).toBe('string');
    expect(card).not.toHaveProperty('vcardPhoto');
  });

  it('does not let the body set the token, counters or photo', async () => {
    const card = await createCard({ ...validBody, secretToken: 'ia-hackhack', tapCount: 999, avatarUrl: 'https://evil.example/x.png' });
    expect(card.secretToken).not.toBe('ia-hackhack');
    expect(card.tapCount).toBe(0);
    expect(card.avatarUrl).toBeNull();
  });

  it('lists, reads and partially updates a card', async () => {
    const card = await createCard();
    const list = await json(await api('/api/admin/nfc-cards', { headers: admin() }));
    expect(list.data.some((c: any) => c.id === card.id)).toBe(true);
    expect(list.data.every((c: any) => !('vcardPhoto' in c))).toBe(true);

    const put = await api(`/api/admin/nfc-cards/${card.id}`, {
      method: 'PUT',
      headers: admin(),
      body: JSON.stringify({ jobTitle: 'Chief Tester', fullNameKa: 'ტესტ ბარათი', phone: '', theme: 'dark' }),
    });
    expect(put.status).toBe(200);
    const updated = (await json(put)).data;
    expect(updated).toMatchObject({ jobTitle: 'Chief Tester', fullNameKa: 'ტესტ ბარათი', phone: null, theme: 'dark', fullName: 'Test Cardholder' });

    expect((await api('/api/admin/nfc-cards/does-not-exist', { headers: admin() })).status).toBe(404);
    expect((await api('/api/admin/nfc-cards/does-not-exist', { method: 'PUT', headers: admin(), body: JSON.stringify({ jobTitle: 'Nope Nope' }) })).status).toBe(404);
  });

  it('records a real on/off switch in the audit log, and a plain edit (even with isActive in the body) as an update', async () => {
    const card = await createCard();
    const put = (body: Record<string, unknown>) => api(`/api/admin/nfc-cards/${card.id}`, { method: 'PUT', headers: admin(), body: JSON.stringify(body) });
    const actions = async () => (await prisma.auditLog.findMany({ where: { targetId: card.id, action: { startsWith: 'nfc-card.' } }, orderBy: { createdAt: 'asc' } })).map((e) => e.action);

    await put({ jobTitle: 'Edited title', isActive: true }); // the editor always sends the whole form: status unchanged
    await put({ isActive: false }); // lost card
    await put({ isActive: false, jobTitle: 'Still off' }); // saved again while off: not a switch
    await put({ isActive: true }); // found again
    expect(await actions()).toEqual(['nfc-card.create', 'nfc-card.update', 'nfc-card.deactivate', 'nfc-card.update', 'nfc-card.activate']);
    const entry = await prisma.auditLog.findFirst({ where: { action: 'nfc-card.deactivate', targetId: card.id } });
    expect(entry?.performedById).toBe(superAdmin.id);
  });

  it('treats a field that only contains spaces as empty instead of rejecting the form', async () => {
    const card = await createCard({ ...validBody, whatsapp: '   ', email: ' ', websiteUrl: '  ', phone: '  ' });
    expect(card).toMatchObject({ whatsapp: null, email: null, websiteUrl: null, phone: null });
  });
});

describe('public API: unlisted card data', () => {
  it('returns only public fields, never ids / counters / photo bytes, and tells crawlers to stay away', async () => {
    const card = await createCard({ ...validBody, fullNameKa: 'ტესტ ბარათი' });
    const res = await api(`/api/public/nfc-cards/${card.secretToken}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive, nosnippet');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const data = (await json(res)).data;
    expect(Object.keys(data).sort()).toEqual(
      ['avatarUrl', 'bio', 'bioKa', 'email', 'fullName', 'fullNameKa', 'jobTitle', 'jobTitleKa', 'organization', 'phone', 'qrSvg', 'socialLinks', 'theme', 'websiteUrl', 'whatsapp'].sort(),
    );
    expect(data).toMatchObject({ fullName: 'Test Cardholder', fullNameKa: 'ტესტ ბარათი', jobTitle: 'Head of Testing', email: 'holder@cdc.test' });
    expect(data.qrSvg.trimStart().startsWith('<svg') || data.qrSvg.trimStart().startsWith('<?xml')).toBe(true);
  });

  it('answers every non-working token with the same 404', async () => {
    const off = await createCard();
    await api(`/api/admin/nfc-cards/${off.id}`, { method: 'PUT', headers: admin(), body: JSON.stringify({ isActive: false }) });
    const bodies = new Set<string>();
    for (const token of [off.secretToken, 'ia-zzzzzzzz', 'x', 'ia-abc%2F..%2Fx', 'a'.repeat(80)]) {
      for (const suffix of ['', '/vcard']) {
        const res = await api(`/api/public/nfc-cards/${token}${suffix}`);
        expect(res.status).toBe(404);
        bodies.add(await res.text());
      }
      expect((await api(`/api/public/nfc-cards/${token}/tap`, { method: 'POST' })).status).toBe(404);
    }
    expect(bodies.size).toBe(1);
  });

  it('counts a tap (only for an active card) and a contact save, but not a HEAD probe', async () => {
    const card = await createCard();
    expect((await api(`/api/public/nfc-cards/${card.secretToken}/tap`, { method: 'POST' })).status).toBe(204);
    expect((await api(`/api/public/nfc-cards/${card.secretToken}/tap`, { method: 'POST' })).status).toBe(204);
    expect((await api(`/api/public/nfc-cards/${card.secretToken}/vcard`, { method: 'HEAD' })).status).toBe(200);
    expect((await api(`/api/public/nfc-cards/${card.secretToken}/vcard`)).status).toBe(200);
    const after = (await json(await api(`/api/admin/nfc-cards/${card.id}`, { headers: admin() }))).data;
    expect(after.tapCount).toBe(2);
    expect(after.contactSaveCount).toBe(1);
    expect(after.lastTapAt).not.toBeNull();
  });
});

describe('public API: vCard', () => {
  it('serves a vCard 3.0 that iPhone / Android open as "add contact"', async () => {
    const card = await createCard({ ...validBody, bio: 'Builds, and tests.' });
    const res = await api(`/api/public/nfc-cards/${card.secretToken}/vcard`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/vcard; charset=utf-8');
    expect(res.headers.get('content-disposition')).toContain('inline; filename="Test_Cardholder_CDC.vcf"');
    expect(res.headers.get('x-robots-tag')).toContain('noindex');
    const text = await res.text();
    expect(text).toContain('BEGIN:VCARD\r\nVERSION:3.0\r\n');
    expect(text).toContain('FN:Test Cardholder\r\n');
    expect(text).toContain('N:Cardholder;Test;;;\r\n');
    expect(text).toContain('ORG:Center of Digital Careers (CDC)\r\n');
    expect(text).toContain('TITLE:Head of Testing\r\n');
    expect(text).toContain('TEL;TYPE=CELL,VOICE:+995599123456\r\n');
    expect(text).toContain('EMAIL;TYPE=INTERNET,WORK:holder@cdc.test\r\n');
    expect(text).toContain('URL:https://www.cdc.org.ge/en\r\n');
    expect(text).toContain('item1.URL:https://www.linkedin.com/in/test-holder/\r\n');
    expect(text).toContain('NOTE:Builds\\, and tests.\r\n');
    expect(text).not.toContain('PHOTO'); // no portrait uploaded yet
  });
});

describe('admin API: photo, QR, rotate, delete', () => {
  it('turns an upload into a stored square image and a vCard photo', async () => {
    const card = await createCard();
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: '#aa3366' } }).png().toBuffer();
    const form = new FormData();
    form.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'portrait.png');
    const res = await api(`/api/admin/nfc-cards/${card.id}/photo`, { method: 'POST', headers: bearer(superAdmin), body: form });
    expect(res.status).toBe(200);
    expect((await json(res)).data.avatarUrl).toBe('https://cdn.test/nfc-cards/portrait.webp');
    const upload = (uploadImage as jest.Mock).mock.calls[0][0];
    expect(upload.mimetype).toBe('image/webp');
    expect(upload.folderName).toBe('nfc-cards');
    const stored = await sharp(upload.buffer).metadata();
    expect([stored.width, stored.height]).toEqual([640, 640]);

    const vcf = await (await api(`/api/public/nfc-cards/${card.secretToken}/vcard`)).text();
    const photoLine = vcf.replace(/\r\n /g, '').split('\r\n').find((l) => l.startsWith('PHOTO;ENCODING=b;TYPE=JPEG:'));
    expect(photoLine).toBeDefined();
    const meta = await sharp(Buffer.from(photoLine!.split(':')[1], 'base64')).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', 300, 300]);

    // replacing the photo removes the old file; removing it clears both the page image and the vCard photo
    (uploadImage as jest.Mock).mockResolvedValueOnce('https://cdn.test/nfc-cards/second.webp');
    const second = new FormData();
    second.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'again.png');
    await api(`/api/admin/nfc-cards/${card.id}/photo`, { method: 'POST', headers: bearer(superAdmin), body: second });
    expect(deleteManagedImage).toHaveBeenCalledWith('https://cdn.test/nfc-cards/portrait.webp');
    const removed = await api(`/api/admin/nfc-cards/${card.id}/photo`, { method: 'DELETE', headers: admin() });
    expect((await json(removed)).data.avatarUrl).toBeNull();
    expect(await (await api(`/api/public/nfc-cards/${card.secretToken}/vcard`)).text()).not.toContain('PHOTO');
  });

  it('refuses non-images, SVG and unreadable files', async () => {
    const card = await createCard();
    const send = async (type: string, bytes: Uint8Array, name: string) => {
      const form = new FormData();
      form.append('photo', new Blob([bytes], { type }), name);
      return api(`/api/admin/nfc-cards/${card.id}/photo`, { method: 'POST', headers: bearer(superAdmin), body: form });
    };
    expect((await send('application/pdf', new Uint8Array([1, 2, 3]), 'x.pdf')).status).toBe(400);
    expect((await send('image/svg+xml', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.svg')).status).toBe(400);
    expect((await send('image/png', new TextEncoder().encode('definitely not a png'), 'fake.png')).status).toBe(400);
    expect((await send('image/heic', new Uint8Array([0, 0, 0, 24]), 'iphone.heic')).status).toBe(400); // libvips here has no HEVC decoder
    // the declared type is only a claim: SVG / GIF bytes labelled image/png must be refused by what they really are
    const svgAsPng = await send('image/png', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="red"/></svg>'), 'sneaky.png');
    expect(svgAsPng.status).toBe(400);
    expect((await json(svgAsPng)).message).toMatch(/JPG, PNG or WebP/);
    const gif = await sharp({ create: { width: 50, height: 50, channels: 3, background: '#112233' } }).gif().toBuffer();
    expect((await send('image/png', new Uint8Array(gif), 'sneaky2.png')).status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
    expect((await api(`/api/admin/nfc-cards/${card.id}/photo`, { method: 'POST', headers: bearer(superAdmin) })).status).toBe(400);
  });

  it('serves the QR of the card link as PNG and SVG downloads', async () => {
    const card = await createCard();
    const png = await api(`/api/admin/nfc-cards/${card.id}/qr?format=png&size=600`, { headers: bearer(superAdmin) });
    expect(png.status).toBe(200);
    expect(png.headers.get('content-type')).toBe('image/png');
    expect(png.headers.get('content-disposition')).toContain('attachment; filename="Test_Cardholder_QR.png"');
    const bytes = Buffer.from(await png.arrayBuffer());
    expect(bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect((await sharp(bytes).metadata()).width).toBe(600);

    const svg = await api(`/api/admin/nfc-cards/${card.id}/qr?format=svg`, { headers: bearer(superAdmin) });
    expect(svg.headers.get('content-type')).toContain('image/svg+xml');
    expect(await svg.text()).toContain('<svg');
    expect((await api('/api/admin/nfc-cards/nope/qr', { headers: bearer(superAdmin) })).status).toBe(404);
    expect((await api(`/api/admin/nfc-cards/${card.id}/qr`)).status).toBe(401);
  });

  it('rotating the token kills the old link at once and keeps the counters', async () => {
    const card = await createCard();
    await api(`/api/public/nfc-cards/${card.secretToken}/tap`, { method: 'POST' });
    const res = await api(`/api/admin/nfc-cards/${card.id}/rotate-token`, { method: 'POST', headers: admin() });
    expect(res.status).toBe(200);
    const rotated = (await json(res)).data;
    expect(rotated.secretToken).not.toBe(card.secretToken);
    expect(rotated.secretToken).toMatch(/^ia-[a-hj-km-np-z2-9]{12}$/);
    expect(rotated.tapCount).toBe(1);
    expect((await api(`/api/public/nfc-cards/${card.secretToken}`)).status).toBe(404);
    expect((await api(`/api/public/nfc-cards/${rotated.secretToken}`)).status).toBe(200);
    const entry = await prisma.auditLog.findFirst({ where: { action: 'nfc-card.rotate-token', targetId: card.id } });
    expect(JSON.stringify(entry)).not.toContain(card.secretToken);
    expect(JSON.stringify(entry)).not.toContain(rotated.secretToken);
    expect((await api('/api/admin/nfc-cards/nope/rotate-token', { method: 'POST', headers: admin() })).status).toBe(404);
  });

  it('deletes a card (and its stored photo); the link is gone afterwards', async () => {
    const card = await createCard();
    const png = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#000000' } }).png().toBuffer();
    const form = new FormData();
    form.append('photo', new Blob([new Uint8Array(png)], { type: 'image/png' }), 'p.png');
    await api(`/api/admin/nfc-cards/${card.id}/photo`, { method: 'POST', headers: bearer(superAdmin), body: form });
    expect((await api(`/api/admin/nfc-cards/${card.id}`, { method: 'DELETE', headers: admin() })).status).toBe(204);
    expect(deleteManagedImage).toHaveBeenCalledWith('https://cdn.test/nfc-cards/portrait.webp');
    expect((await api(`/api/public/nfc-cards/${card.secretToken}`)).status).toBe(404);
    expect((await api(`/api/admin/nfc-cards/${card.id}`, { method: 'DELETE', headers: admin() })).status).toBe(404);
  });
});

describe('rate limiting', () => {
  it('limits the browser-called routes per IP but never the server-rendered page lookup (its IP is shared by all visitors)', async () => {
    const card = await createCard();
    const hit = (suffix: string, method = 'GET') => api(`/api/public/nfc-cards/${card.secretToken}${suffix}`, { method });
    const statuses: number[] = [];
    for (let batch = 0; batch < 8; batch += 1) {
      statuses.push(...(await Promise.all(Array.from({ length: 40 }, () => hit('/tap', 'POST')))).map((r) => r.status));
    }
    expect(statuses).toContain(429); // 320 taps from one address: the 300 budget is spent
    expect((await hit('/vcard')).status).toBe(429); // same bucket
    // ... while the page data stays available to everyone, however busy the frontend server is
    const page = await Promise.all(Array.from({ length: 40 }, () => hit('')));
    expect(page.every((r) => r.status === 200)).toBe(true);
  });
});
