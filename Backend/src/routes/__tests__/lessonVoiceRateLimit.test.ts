/** QA block 3: starting a narration-voice render is capped per learner (each one is a paid TTS job). */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import voiceRouter from '../courses/lessonVoice';
import { errorHandler } from '../../middleware/errorHandler';

let server: Server;
let baseUrl: string;
beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/courses', voiceRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const l = app.listen(0, '127.0.0.1', () => resolve(l)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

const post = (u: { id: string; email: string; role: string } | null) =>
  fetch(`${baseUrl}/courses/lessons/none/narration-voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(u ? { Authorization: `Bearer ${jwt.sign({ userId: u.id, role: u.role, email: u.email, purpose: 'session' }, JWT_SECRET, { expiresIn: '5m' })}` } : {}) },
    body: JSON.stringify({ language: 'xx' }), // invalid on purpose: no job is ever started, only the budget is spent
  });

describe('POST /courses/lessons/:lessonId/narration-voice', () => {
  it('needs a session', async () => {
    expect((await post(null)).status).toBe(401);
  });

  it('throttles the 13th attempt of one learner but not another learner', async () => {
    const a = await createUser({});
    const b = await createUser({});
    for (let i = 0; i < 12; i++) expect((await post(a)).status).toBe(400);
    expect((await post(a)).status).toBe(429);
    expect((await post(b)).status).toBe(400);
  });
});
