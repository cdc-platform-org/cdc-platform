/**
 * Security audit F5 — product moderation must not fetch seller-typed image URLs from private addresses.
 * A local HTTP server stands in for "an internal service": before the fix moderateProduct fetched it; now it is never hit.
 */
import http from 'http';
import { AddressInfo } from 'net';

jest.mock('../../ai/aiAgentService', () => ({
  isAiAgentConfigured: () => true,
  callTextModel: jest.fn(async () =>
    JSON.stringify({ score: 90, confidence: 0.9, verdict: 'APPROVE', reasoningKa: 'ok', reasoningEn: 'ok' })
  ),
}));

import { moderateProduct } from '../productModerationService';

let internal: http.Server;
let hits = 0;
let internalUrl: string;

beforeAll(async () => {
  internal = http.createServer((_req, res) => {
    hits += 1;
    res.writeHead(200, { 'Content-Type': 'image/png' });
    res.end(Buffer.from([137, 80, 78, 71]));
  });
  await new Promise<void>((resolve) => internal.listen(0, '127.0.0.1', resolve));
  internalUrl = `http://127.0.0.1:${(internal.address() as AddressInfo).port}/secret.png`;
});
afterAll(async () => {
  await new Promise<void>((resolve) => internal.close(() => resolve()));
});

const base = { title: 'T', description: 'D', category: 'c', price: 100 };

describe('moderateProduct image fetching', () => {
  it('never contacts loopback / metadata / private hosts, and reports them as broken images', async () => {
    const metadata = 'http://169.254.169.254/latest/meta-data/x.png';
    const result = await moderateProduct({ ...base, imageUrl: internalUrl, previewImages: [internalUrl, metadata, 'http://[::1]/x.png', 'http://user:pw@example.com/x.png'] });
    expect(hits).toBe(0);
    expect(result?.brokenImageUrls).toEqual(expect.arrayContaining([internalUrl, metadata, 'http://[::1]/x.png', 'http://user:pw@example.com/x.png']));
  });
});
