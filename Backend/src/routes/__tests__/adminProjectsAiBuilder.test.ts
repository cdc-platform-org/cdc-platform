/**
 * AI Project Builder (POST /api/admin/projects/ai-builder/parse) over HTTP against the real test Postgres.
 * Regression for the prod bug of 2026-12-17: 18 event photos hit multer's 15-file cap and the admin saw a bare
 * 500 "Server error". Storage and the AI model are mocked; the test checks the photo cap, the clear 400 above it,
 * and that only a few downscaled photos are sent to the model while every photo goes to the gallery.
 */
import 'express-async-errors';
import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import adminProjectRoutes from '../admin/adminProjects';
import { uploadImage } from '../../services/integrations/imageStorage';
import { callTextModel } from '../../services/ai/aiAgentService';
import { BACKEND_URL } from '../../utils/env';
import {
  AI_BUILDER_BATCH_PHOTOS,
  AI_BUILDER_MAX_GALLERY,
  AI_BUILDER_MAX_PHOTOS,
  AI_BUILDER_MAX_PHOTO_MB,
  AI_BUILDER_MODEL_PHOTOS,
  AI_BUILDER_MODEL_EDGE_PX,
  AI_BUILDER_THUMB_EDGE_PX,
} from '../../services/content/projectAiPhotos';

let uploadCount = 0;
// Like the real store: the photo comes back as `<name>.webp` under /uploads/projects/ (the local-storage URL shape).
jest.mock('../../services/integrations/imageStorage', () => ({
  uploadImage: jest.fn(async (params: { filename: string; folderName: string }) => {
    uploadCount++;
    const { BACKEND_URL: backend } = jest.requireActual('../../utils/env');
    return `${backend}/uploads/${params.folderName}/${params.filename.replace(/\.[^.]+$/, '')}.webp`;
  }),
}));
jest.mock('../../services/ai/aiAgentService', () => {
  const actual = jest.requireActual('../../services/ai/aiAgentService');
  return {
    ...actual,
    isAiAgentConfigured: () => true,
    callTextModel: jest.fn(async () => JSON.stringify({
      title: 'Vibe Coding Camp', date: '2026-07-10', location: 'Tbilisi', shortDescription: 'A coding camp.', fullContent: '<p>Students built apps.</p>',
    })),
  };
});

type User = Awaited<ReturnType<typeof createUser>>;
let server: Server;
let base: string;
let manager: User;
let student: User;
let photo: Buffer;

const bearer = (user: User) => ({ Authorization: `Bearer ${jwt.sign({ userId: user.id, role: 'Student', email: user.email }, JWT_SECRET, { algorithm: 'HS256' })}` });

function form(count: number, notes = 'Vibe coding camp, July 2026', file: Buffer = photo, type = 'image/jpeg') {
  const body = new FormData();
  for (let i = 0; i < count; i++) body.append('photos', new Blob([file], { type }), `p${i}.jpg`);
  body.append('notes', notes);
  return body;
}
const parse = (user: User | null, body: FormData) =>
  fetch(`${base}/api/admin/projects/ai-builder/parse`, { method: 'POST', headers: user ? bearer(user) : {}, body });
const uploadBatch = (user: User | null, body: FormData) =>
  fetch(`${base}/api/admin/projects/ai-builder/photos`, { method: 'POST', headers: user ? bearer(user) : {}, body });
const storedUrl = (i: number) => `${BACKEND_URL}/uploads/projects/project-1-${i}.webp`;
function urlForm(urls: string[], samples: number, notes = 'Vibe coding camp, July 2026') {
  const body = form(samples, notes);
  body.append('imageUrls', JSON.stringify(urls));
  return body;
}

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/projects', adminProjectRoutes);
  // Same contract as middleware/errorHandler.ts: an error without .status becomes a bare 500 "Server error".
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.status || 500).json({ message: error.status ? error.message : 'Server error' });
  app.use(errors);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  manager = await createUser({ adminRole: 'MANAGER', role: 'SuperAdmin' });
  student = await createUser({});
  // A phone-sized photo, so the downscale before the AI call is observable.
  photo = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: { r: 120, g: 80, b: 200 } } }).jpeg().toBuffer();
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  uploadCount = 0;
  jest.clearAllMocks();
});

describe('POST /api/admin/projects/ai-builder/parse', () => {
  it('refuses anonymous callers and non-admins', async () => {
    expect((await parse(null, form(1))).status).toBe(401);
    expect((await parse(student, form(1))).status).toBe(403);
  });

  it('asks for at least one photo', async () => {
    const res = await parse(manager, form(0));
    expect(res.status).toBe(400);
  });

  it('accepts 18 photos (the prod case): every photo goes to the gallery, only a few small ones to the model', async () => {
    const res = await parse(manager, form(18));
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as any;
    expect(data.title).toBe('Vibe Coding Camp');
    expect(data.coverImage.startsWith(`${BACKEND_URL}/uploads/projects/`)).toBe(true);
    expect(data.galleryImages).toHaveLength(17);
    expect(uploadImage).toHaveBeenCalledTimes(36); // each photo + its preview copy

    const imageParts = (callTextModel as jest.Mock).mock.calls[0][2] as { mimeType: string; data: string }[];
    expect(imageParts).toHaveLength(AI_BUILDER_MODEL_PHOTOS);
    for (const part of imageParts) {
      expect(part.mimeType).toBe('image/jpeg');
      const meta = await sharp(Buffer.from(part.data, 'base64')).metadata();
      expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(AI_BUILDER_MODEL_EDGE_PX);
    }
  });

  it('answers too many photos with a clear 400, not a bare 500 "Server error"', async () => {
    const res = await parse(manager, form(AI_BUILDER_MAX_PHOTOS + 1));
    expect(res.status).toBe(400);
    const body = (await res.json()) as any;
    expect(body.message).toContain(String(AI_BUILDER_MAX_PHOTOS));
    expect(body.code).toBe('TOO_MANY_PHOTOS');
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('answers a photo over the size cap with 413 PHOTO_TOO_LARGE', async () => {
    const res = await parse(manager, form(1, 'notes', Buffer.alloc(AI_BUILDER_MAX_PHOTO_MB * 1024 * 1024 + 1)));
    expect(res.status).toBe(413);
    expect(((await res.json()) as any).code).toBe('PHOTO_TOO_LARGE');
  });

  it('refuses to invent a draft when no photo is readable and there are no notes, but returns the stored photos', async () => {
    const heicLike = Buffer.from('not really an image');
    const res = await parse(manager, form(2, '', heicLike, 'image/heic'));
    expect(res.status).toBe(422);
    const body = (await res.json()) as any;
    expect(body.code).toBe('PHOTOS_UNREADABLE');
    expect(body.data.galleryImages).toHaveLength(1);
    expect(callTextModel).not.toHaveBeenCalled();
  });

  it('still drafts from the notes when the photos are unreadable', async () => {
    const res = await parse(manager, form(1, 'Robotics day in Batumi', Buffer.from('nope'), 'image/heic'));
    expect(res.status).toBe(200);
    expect((callTextModel as jest.Mock).mock.calls[0][2]).toEqual([]);
  });
});

describe('POST /api/admin/projects/ai-builder/photos (gallery batches)', () => {
  it('refuses anonymous callers and non-admins', async () => {
    expect((await uploadBatch(null, form(1))).status).toBe(401);
    expect((await uploadBatch(student, form(1))).status).toBe(403);
  });

  it('stores a batch in order, each photo with a small preview copy next to it', async () => {
    const res = await uploadBatch(manager, form(AI_BUILDER_BATCH_PHOTOS));
    expect(res.status).toBe(201);
    const { data } = (await res.json()) as any;
    expect(data.urls).toHaveLength(AI_BUILDER_BATCH_PHOTOS);
    const calls = (uploadImage as jest.Mock).mock.calls.map((c) => c[0] as { filename: string; buffer: Buffer });
    expect(calls).toHaveLength(AI_BUILDER_BATCH_PHOTOS * 2);
    for (const url of data.urls as string[]) {
      const base = url.split('/').pop()!.replace(/\.webp$/, '');
      const thumb = calls.find((c) => c.filename === `${base}-thumb.webp`);
      expect(thumb).toBeDefined();
      const meta = await sharp(thumb!.buffer).metadata();
      expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(AI_BUILDER_THUMB_EDGE_PX);
    }
  });

  it('still returns the photo when its preview copy cannot be stored', async () => {
    (uploadImage as jest.Mock).mockImplementationOnce(async (p: { filename: string }) => `${BACKEND_URL}/uploads/projects/${p.filename.replace(/\.[^.]+$/, '')}.webp`);
    (uploadImage as jest.Mock).mockImplementationOnce(async () => { throw new Error('storage hiccup'); });
    const res = await uploadBatch(manager, form(1));
    expect(res.status).toBe(201);
    expect(((await res.json()) as any).data.urls).toHaveLength(1);
  });

  it('makes no preview when the photo was not stored as WebP (the browser would not find it)', async () => {
    (uploadImage as jest.Mock).mockImplementationOnce(async () => `${BACKEND_URL}/uploads/projects/original.heic`);
    const res = await uploadBatch(manager, form(1));
    expect(res.status).toBe(201);
    expect(uploadImage).toHaveBeenCalledTimes(1);
  });

  it('refuses an SVG (stored as-is it could carry script)', async () => {
    const body = new FormData();
    body.append('photos', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"/>'], { type: 'image/svg+xml' }), 'x.svg');
    expect((await uploadBatch(manager, body)).status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it('refuses a batch bigger than the batch size with 400 TOO_MANY_PHOTOS', async () => {
    const res = await uploadBatch(manager, form(AI_BUILDER_BATCH_PHOTOS + 1));
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).code).toBe('TOO_MANY_PHOTOS');
  });
});

describe('POST /api/admin/projects/ai-builder/parse with a stored gallery (up to 150 photos)', () => {
  it('drafts a 150-photo event without uploading anything again; the model sees only the samples', async () => {
    const urls = Array.from({ length: AI_BUILDER_MAX_GALLERY }, (_, i) => storedUrl(i));
    const res = await parse(manager, urlForm(urls, AI_BUILDER_MODEL_PHOTOS));
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as any;
    expect(data.coverImage).toBe(urls[0]);
    expect(data.galleryImages).toEqual(urls.slice(1));
    expect(uploadImage).not.toHaveBeenCalled();
    expect((callTextModel as jest.Mock).mock.calls[0][2]).toHaveLength(AI_BUILDER_MODEL_PHOTOS);
  });

  it('refuses more than 150 photos', async () => {
    const urls = Array.from({ length: AI_BUILDER_MAX_GALLERY + 1 }, (_, i) => storedUrl(i));
    const res = await parse(manager, urlForm(urls, 1));
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).code).toBe('INVALID_IMAGE_URLS');
  });

  it('refuses a URL this server did not store', async () => {
    for (const bad of ['https://evil.test/projects/x.webp', `${BACKEND_URL}/uploads/avatars/x.webp`, `${BACKEND_URL}/uploads/projects/../avatars/x.webp`]) {
      const res = await parse(manager, urlForm([storedUrl(0), bad], 1));
      expect(res.status).toBe(400);
    }
    expect(callTextModel).not.toHaveBeenCalled();
  });

  it('refuses imageUrls that are not a JSON array', async () => {
    const body = form(1);
    body.append('imageUrls', 'not json');
    expect((await parse(manager, body)).status).toBe(400);
  });
});
