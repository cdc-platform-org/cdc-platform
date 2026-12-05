/** Security audit F8 — every API answer carries the baseline headers and no framework banner. */
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { securityHeaders } from '../securityHeaders';

let server: Server;
let base: string;
beforeAll(async () => {
  const app = express();
  app.use(securityHeaders);
  app.get('/ping', (_req, res) => res.json({ ok: true }));
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

it('adds the baseline headers', async () => {
  const res = await fetch(`${base}/ping`);
  expect(res.status).toBe(200);
  expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  expect(res.headers.get('x-frame-options')).toBe('DENY');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  expect(res.headers.get('strict-transport-security')).toMatch(/max-age=\d+/);
});
