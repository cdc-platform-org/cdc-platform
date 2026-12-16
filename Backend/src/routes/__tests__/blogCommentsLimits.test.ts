/**
 * QA block 5: the blog comment endpoints had no brakes. POST needed only a session (no rate limit), and the public GET returned
 * EVERY comment of a post with its author joined — an unbounded response that grows with every spam comment.
 */
import 'express-async-errors';
import express from 'express';
import { randomUUID } from 'crypto';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import blogRouter from '../blog';
import { errorHandler } from '../../middleware/errorHandler';

let server: Server;
let baseUrl: string;
beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/blog', blogRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const l = app.listen(0, '127.0.0.1', () => resolve(l)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

const tokenFor = (u: { id: string; email: string; role: string }) =>
  jwt.sign({ userId: u.id, role: u.role, email: u.email, purpose: 'session' }, JWT_SECRET, { expiresIn: '10m' });

async function post(authorId: string) {
  return prisma.blogPost.create({
    data: { slug: `qa-${randomUUID()}`, title: 't', description: 'd', category: 'c', content: 'x', authorId, published: true },
  });
}

describe('blog comments', () => {
  it('rate-limits comment posting per user (the 11th in the window is refused, another user is not)', async () => {
    const author = await createUser({});
    const a = await createUser({});
    const b = await createUser({});
    const p = await post(author.id);
    const send = (u: typeof a) => fetch(`${baseUrl}/blog/${p.id}/comments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenFor(u)}` }, body: JSON.stringify({ content: 'hello' }),
    });
    for (let i = 0; i < 10; i++) expect((await send(a)).status).toBe(201);
    const blocked = await send(a);
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).not.toBeNull();
    expect((await send(b)).status).toBe(201);
  });

  it('caps the public comment list at 500 (oldest first)', async () => {
    const author = await createUser({});
    const p = await post(author.id);
    const base = Date.now() - 1_000_000;
    await prisma.blogComment.createMany({
      data: Array.from({ length: 505 }, (_, i) => ({ postId: p.id, authorId: author.id, content: `c${i}`, createdAt: new Date(base + i * 1000) })),
    });
    const res = await fetch(`${baseUrl}/blog/${p.id}/comments`);
    const body = (await res.json()) as { data: { content: string }[] };
    expect(body.data).toHaveLength(500);
    expect(body.data[0].content).toBe('c0');
    expect(body.data[499].content).toBe('c499');
  });
});
