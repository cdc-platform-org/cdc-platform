/**
 * Security audit F7 — the legacy /api/upload/video endpoints (no owner record on the blobs) are staff-only:
 * an ordinary signed-in user can neither mint a download link for someone else's blob nor push a 100 MB upload.
 */
import 'express-async-errors';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { prisma } from '../../lib/prisma';
import { createUser } from '../../test/factories';
import { signToken } from '../auth/shared';
import uploadRouter from '../upload';

jest.mock('../../services/integrations/privateBlobStorage', () => ({
  privateContainerReady: Promise.resolve(),
  uploadPrivateBlob: jest.fn(async () => undefined),
  getSignedBlobUrl: jest.fn(async (name: string) => `https://blob.test/${name}?sig=x`),
  privateBlobExists: jest.fn(async () => true),
}));
jest.mock('../../services/integrations/videoCompressionService', () => ({
  shouldCompress: () => false,
  compressVideoBuffer: jest.fn(),
}));

const BLOB = 'video-1700000000000-123e4567-e89b-12d3-a456-426614174000.mp4';
let server: Server;
let url: string;
let memberToken: string;
let managerToken: string;

beforeAll(async () => {
  const member = await createUser();
  const manager = await createUser({ adminRole: 'MANAGER' });
  memberToken = await signToken(member);
  managerToken = await signToken(manager);
  const app = express();
  app.use('/api/upload', uploadRouter);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/upload`;
});
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

const get = (token?: string) => fetch(`${url}/video/${BLOB}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
function post(token?: string) {
  const form = new FormData();
  form.append('video', new Blob([Buffer.from('not-really-a-video')], { type: 'video/mp4' }), 'a.mp4');
  return fetch(`${url}/video`, { method: 'POST', body: form, headers: token ? { Authorization: `Bearer ${token}` } : {} });
}

it('rejects anonymous callers', async () => {
  expect((await get()).status).toBe(401);
  expect((await post()).status).toBe(401);
});

it('refuses an ordinary signed-in user on both endpoints', async () => {
  expect((await get(memberToken)).status).toBe(403);
  expect((await post(memberToken)).status).toBe(403);
});

it('still works for staff', async () => {
  const link = await get(managerToken);
  expect(link.status).toBe(200);
  expect(((await link.json()) as { video_url: string }).video_url).toContain(BLOB);
  expect((await post(managerToken)).status).toBe(201);
});
