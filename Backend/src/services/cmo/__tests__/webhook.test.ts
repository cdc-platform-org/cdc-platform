import { createHmac } from 'crypto';
import express from 'express';
import type { Server } from 'http';
import router from '../../../routes/cmoWebhook';
import { captureEvents } from '../leads';
import { equalSecret, hasLeadKeyword, parseEvents, validSignature } from '../webhook';

jest.mock('../leads', () => ({ captureEvents: jest.fn(async () => 1) }));
const now = new Date('2026-11-25T12:00:00Z');
const body = () => ({ object: 'instagram', entry: [{ id: 'ig1', time: now.getTime() / 1000,
  changes: [{ field: 'comments', value: { id: 'comment1', text: 'PRINT please', from: { id: 'buyer1' }, media: { id: 'media1' } } }] }] });
beforeEach(() => {
  process.env.META_APP_SECRET = 'app-secret';
  process.env.META_PAGE_ID = 'page1';
  process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID = 'ig1';
  process.env.META_WEBHOOK_VERIFY_TOKEN = 'verify-secret';
  jest.clearAllMocks();
});
it('verifies the exact raw bytes and rejects tampering or malformed signatures', () => {
  const raw = Buffer.from('{ "a": 1 }');
  const signature = `sha256=${createHmac('sha256', 'app-secret').update(raw).digest('hex')}`;
  expect(validSignature(raw, signature)).toBe(true);
  expect(validSignature(Buffer.from('{"a":1}'), signature)).toBe(false);
  expect(validSignature(raw, 'sha256=bad')).toBe(false);
  expect(validSignature(undefined, signature)).toBe(false);
  expect(equalSecret('', '')).toBe(false);
});
it('matches exact trigger words including Georgian, not substrings', () => {
  for (const word of ['print', 'LINK!', 'რა ფასი აქვს?', 'PRINT please']) expect(hasLeadKeyword(word)).toBe(true);
  for (const word of ['blueprint', 'hyperlink', 'ფასიანი', 'normal comment']) expect(hasLeadKeyword(word)).toBe(false);
});
it('accepts only owned-account comments, ignores self replies and stale events', () => {
  expect(parseEvents(body(), now)).toMatchObject([{ eventKey: 'INSTAGRAM:ig1:COMMENT:comment1', senderId: 'buyer1', mediaId: 'media1' }]);
  const foreign = body(); foreign.entry[0].id = 'other';
  expect(parseEvents(foreign, now)).toEqual([]);
  const self = body(); self.entry[0].changes[0].value.from.id = 'ig1';
  expect(parseEvents(self, now)).toEqual([]);
  expect(parseEvents(body(), new Date(now.getTime() + 8 * 86400000))).toEqual([]);
});
it('parses Facebook feed comments and ignores deletes', () => {
  const fb = { object: 'page', entry: [{ id: 'page1', time: now.getTime() / 1000, changes: [{ field: 'feed', value: {
    item: 'comment', verb: 'add', comment_id: 'page1_comment1', post_id: 'page1_post1', message: 'ფასი', from: { id: 'buyer1' },
  } }] }] };
  expect(parseEvents(fb, now)[0]).toMatchObject({ channel: 'FACEBOOK', objectId: 'page1_comment1', mediaId: 'page1_post1' });
  fb.entry[0].changes[0].value.verb = 'remove';
  expect(parseEvents(fb, now)).toEqual([]);
});
it('filters echoed and expired DMs', () => {
  const dm = { object: 'instagram', entry: [{ id: 'ig1', messaging: [{ sender: { id: 'buyer1' }, recipient: { id: 'ig1' }, timestamp: now.getTime(), message: { mid: 'mid1', text: 'What size?', is_echo: false } }] }] };
  expect(parseEvents(dm, now)[0]).toMatchObject({ kind: 'MESSAGE', text: 'What size?' });
  dm.entry[0].messaging[0].message.is_echo = true;
  expect(parseEvents(dm, now)).toEqual([]);
  dm.entry[0].messaging[0].message.is_echo = false;
  expect(parseEvents(dm, new Date(now.getTime() + 25 * 3600000))).toEqual([]);
});

describe('webhook HTTP boundary', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    const app = express();
    app.use(express.json({ verify: (req, _res, raw) => { (req as typeof req & { rawBody?: Buffer }).rawBody = raw; } }));
    app.use('/webhook', router);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/webhook`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  it('returns the verification challenge only for the configured token', async () => {
    const result = await fetch(`${base}?hub.mode=subscribe&hub.verify_token=verify-secret&hub.challenge=123`);
    expect(result.status).toBe(200); expect(await result.text()).toBe('123');
    expect((await fetch(`${base}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=123`)).status).toBe(403);
  });
  it('rejects unsigned events and persists signed ones before acknowledging', async () => {
    const raw = JSON.stringify(body());
    expect((await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw })).status).toBe(401);
    expect(captureEvents).not.toHaveBeenCalled();
    const result = await fetch(base, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json',
      'x-hub-signature-256': `sha256=${createHmac('sha256', 'app-secret').update(raw).digest('hex')}` } });
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ saved: 1 });
    expect(captureEvents).toHaveBeenCalledTimes(1);
  });
});
