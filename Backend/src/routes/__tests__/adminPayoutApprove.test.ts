/**
 * QA block 2: approving payouts must never push earningsBalance below zero. /approve read the balance BEFORE its
 * transaction and then decremented unconditionally, so two different pending requests of one student, approved
 * together, both passed the read and the wallet went negative (money paid out that was never earned).
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser, createPayoutRequest } from '../../test/factories';
import adminPayoutsRouter from '../admin/adminPayouts';
import { processAutoApprovedPayouts } from '../../services/payments/bogPayoutService';
import { errorHandler } from '../../middleware/errorHandler';

let server: Server;
let baseUrl: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use('/payouts', adminPayoutsRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => { const l = app.listen(0, '127.0.0.1', () => resolve(l)); });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise((r) => server.close(r));
  await prisma.$disconnect();
});

const call = (admin: { id: string; email: string; role: string }, path: string, body: unknown = {}) =>
  fetch(`${baseUrl}/payouts${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt.sign({ userId: admin.id, role: admin.role, email: admin.email, purpose: 'session' }, JWT_SECRET, { expiresIn: '5m' })}` },
    body: JSON.stringify(body),
  });
const balance = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).earningsBalance;

describe('admin payout approval', () => {
  it('two requests that together exceed the balance: exactly one is approved, balance never negative', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
    const student = await createUser({ earningsBalance: 10000 });
    const a = await createPayoutRequest({ userId: student.id, amount: 6000 });
    const b = await createPayoutRequest({ userId: student.id, amount: 6000 });
    const [ra, rb] = await Promise.all([call(admin, `/${a.id}/approve`), call(admin, `/${b.id}/approve`)]);
    expect([ra.status, rb.status].sort()).toEqual([200, 400]);
    expect(await balance(student.id)).toBe(4000);
    const statuses = (await prisma.payoutRequest.findMany({ where: { userId: student.id } })).map((r) => r.status).sort();
    expect(statuses).toEqual(['APPROVED', 'PENDING']); // the loser stays reviewable, not half-approved
    expect(await prisma.walletEntry.count({ where: { userId: student.id, type: 'PAYOUT_DEBIT' } })).toBe(1);
  });

  it('re-checks the balance inside the transaction: a stale pre-read cannot overdraw the wallet', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
    const student = await createUser({ earningsBalance: 1000 });
    const r = await createPayoutRequest({ userId: student.id, amount: 6000 });
    // Deterministic stand-in for the race: the advisory read (made before the transaction) sees a stale, larger balance.
    const real = prisma.user.findUnique.bind(prisma.user);
    const spy = jest.spyOn(prisma.user, 'findUnique').mockImplementation(((args: { where: { id?: string } }) =>
      args?.where?.id === student.id ? Promise.resolve({ earningsBalance: 99999 }) : real(args as never)) as never);
    try {
      expect((await call(admin, `/${r.id}/approve`)).status).toBe(400);
    } finally {
      spy.mockRestore();
    }
    expect(await balance(student.id)).toBe(1000);
    expect((await prisma.payoutRequest.findUniqueOrThrow({ where: { id: r.id } })).status).toBe('PENDING');
    expect(await prisma.walletEntry.count({ where: { userId: student.id } })).toBe(0);
  });

  it('approves a request the balance covers and refuses a non-admin', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
    const student = await createUser({ earningsBalance: 5000 });
    const r = await createPayoutRequest({ userId: student.id, amount: 5000 });
    expect((await call(student, `/${r.id}/approve`)).status).toBe(403);
    expect((await call(admin, `/${r.id}/approve`)).status).toBe(200);
    expect(await balance(student.id)).toBe(0);
    expect((await call(admin, `/${r.id}/approve`)).status).toBe(400); // already reviewed
  });

  it('mark-paid only works once, from APPROVED', async () => {
    const admin = await createUser({ adminRole: 'SUPER_ADMIN', role: 'SuperAdmin' });
    const student = await createUser({ earningsBalance: 5000 });
    const r = await createPayoutRequest({ userId: student.id, amount: 1000 });
    expect((await call(admin, `/${r.id}/mark-paid`)).status).toBe(400); // still PENDING
    await call(admin, `/${r.id}/approve`);
    expect((await call(admin, `/${r.id}/mark-paid`)).status).toBe(200);
    expect((await call(admin, `/${r.id}/mark-paid`)).status).toBe(400);
  });
});

describe('auto-approval sweep', () => {
  it('never overdraws: of two LOW-risk requests only the one the balance covers is approved', async () => {
    const student = await createUser({ earningsBalance: 7000 });
    const a = await createPayoutRequest({ userId: student.id, amount: 5000, riskTier: 'LOW' });
    const b = await createPayoutRequest({ userId: student.id, amount: 5000, riskTier: 'LOW' });
    const [r1, r2] = await Promise.all([processAutoApprovedPayouts(), processAutoApprovedPayouts()]);
    const approved = [...r1.approvedIds, ...r2.approvedIds].filter((id) => id === a.id || id === b.id);
    expect(approved).toHaveLength(1);
    expect(await balance(student.id)).toBe(2000);
  });
});
