/** QA block 2: POST /promos/validate is an oracle for promo / gift-card codes, so it is capped per signed-in user. */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import promoRouter from '../promos';
import { errorHandler } from '../../middleware/errorHandler';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/promos', promoRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const l = app.listen(0, '127.0.0.1', () => resolve(l)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

const tokenFor = (u: { id: string; email: string; role: string }) =>
  jwt.sign({ userId: u.id, role: u.role, email: u.email, purpose: 'session' }, JWT_SECRET, { expiresIn: '1h' });
const post = (token: string | null) => fetch(`${baseUrl}/promos/validate`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify({ code: 'NOPE-NOT-A-CODE', targetType: 'COURSE', targetId: 'x' }),
});

describe('POST /promos/validate', () => {
  it('requires a session', async () => {
    expect((await post(null)).status).toBe(401);
  });

  it('answers 400 for an unknown code and throttles the 31st attempt of the same user only', async () => {
    const a = await createUser({});
    const b = await createUser({});
    const tokenA = tokenFor(a as never);
    for (let i = 0; i < 30; i++) expect((await post(tokenA)).status).toBe(400);
    const blocked = await post(tokenA);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();
    expect((await post(tokenFor(b as never))).status).toBe(400); // another user on the same IP is unaffected
  });
});
