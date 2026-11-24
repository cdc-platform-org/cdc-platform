import express from 'express';
import type { Server } from 'http';
import { registerCmo } from '../runtime';
import { prisma } from '../../../lib/prisma';

jest.mock('../../../lib/prisma', () => ({ prisma: { cmoTask: { findMany: jest.fn() }, cmoCampaign: { groupBy: jest.fn() } } }));
describe('CMO access boundaries and disabled rollout', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    process.env.CMO_ENABLED = 'false';
    process.env.CRON_SECRET = 'cmo-cron-secret';
    const app = express();
    app.use(express.json());
    registerCmo(app);
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  it('rejects anonymous admin requests', async () => {
    expect((await fetch(`${base}/api/admin/cmo/status`)).status).toBe(401);
    expect(prisma.cmoCampaign.groupBy).not.toHaveBeenCalled();
  });
  it('rejects missing or incorrect cron credentials', async () => {
    expect((await fetch(`${base}/api/cron/cmo/analytics`, { method: 'POST' })).status).toBe(401);
    expect((await fetch(`${base}/api/cron/cmo/analytics`, { method: 'POST', headers: { 'x-cron-secret': 'wrong' } })).status).toBe(401);
  });
  it('performs no analytics reads with a valid cron secret while disabled', async () => {
    const result = await fetch(`${base}/api/cron/cmo/analytics`, { method: 'POST', headers: { 'x-cron-secret': 'cmo-cron-secret' } });
    expect(result.status).toBe(200); expect(await result.json()).toEqual({ status: 'disabled' });
    expect(prisma.cmoTask.findMany).not.toHaveBeenCalled();
  });
});
