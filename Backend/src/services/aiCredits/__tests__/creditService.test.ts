// AI-tool credits: the Tbilisi day, spending order (daily allowance first, then the wallet), all-or-nothing
// spends under concurrency, refunds, who is metered, top-up fulfilment, and the access middleware.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { AI_TOOL_PAYMENT_NOTE } from '../../../config/aiToolSubscriptions';
import { creditDayKey, creditResetAt, secondsUntilCreditReset } from '../creditClock';
import { DAILY_CREDITS, TOOL_CREDIT_COSTS, TOPUP_PACKS, creditCostOf } from '../creditCosts';
import { CreditLimitError, getCreditStatus, hasPaidToolPass, refundCredits, spendCredits, spendCreditsIfMetered } from '../creditService';
import { completeAiCreditTopup } from '../topupService';
import { requireDigitalToolAccess } from '../../marketplace/digitalToolAccessService';

async function grantPaidPass(userId: string, toolKey = 'educator-hub', days = 30) {
  const now = new Date();
  await prisma.accessGrant.create({ data: { userId, resourceType: 'DIGITAL_TOOL', resourceId: toolKey, startsAt: new Date(now.getTime() - 1000), expiresAt: new Date(now.getTime() + days * 86_400_000), note: `${AI_TOOL_PAYMENT_NOTE}test-${userId}`, createdById: userId } });
}

afterAll(async () => { await prisma.$disconnect(); });

describe('credit day (Asia/Tbilisi)', () => {
  it('rolls over at 00:00 Tbilisi (UTC+4), not at UTC midnight', () => {
    const lateEvening = new Date('2026-11-30T19:59:00Z'); // 23:59 in Tbilisi
    expect(creditDayKey(lateEvening)).toBe('2026-11-30');
    expect(secondsUntilCreditReset(lateEvening)).toBe(60);
    const justAfter = new Date('2026-11-30T20:00:00Z'); // 00:00 next day
    expect(creditDayKey(justAfter)).toBe('2026-12-01');
    expect(secondsUntilCreditReset(justAfter)).toBe(86_400);
    expect(creditDayKey(new Date('2026-11-30T00:30:00Z'))).toBe('2026-11-30'); // already 04:30 in Tbilisi
    expect(creditResetAt(lateEvening).toISOString()).toBe('2026-11-30T20:00:00.000Z');
  });
});

describe('price list', () => {
  it('has the approved numbers', () => {
    expect(DAILY_CREDITS).toBe(16);
    expect(TOPUP_PACKS.map((p) => [p.priceTetri, p.credits])).toEqual([[500, 75], [1000, 150], [1500, 225]]);
    expect(creditCostOf('mentor.message') + creditCostOf('mentor.escalation')).toBe(4); // a gpt-4o mentor message
    expect(creditCostOf('educator.essay-grade')).toBe(6);
    expect(creditCostOf('cnc-dxf.vector')).toBe(1);
    expect(creditCostOf('cnc-dxf.ai-portrait')).toBe(5);
    expect(creditCostOf('mentor.opening')).toBe(0);
    for (const credits of Object.values(TOOL_CREDIT_COSTS)) expect(Number.isInteger(credits) && credits >= 0).toBe(true);
  });

  it('keeps every top-up pack at 15 credits per GEL (about 85% margin at 1 tetri of cost per credit)', () => {
    for (const pack of TOPUP_PACKS) expect(pack.credits / (pack.priceTetri / 100)).toBe(15);
  });
});

describe('spending', () => {
  it("uses the day's allowance first, then the wallet, and refuses a spend it cannot pay in full", async () => {
    const user = await createUser();
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 10 } });
    const now = new Date('2026-11-30T10:00:00Z');

    const a = await spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now); // 6
    const b = await spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now); // 12
    expect([a!.fromDaily, a!.fromTopup, b!.fromDaily, b!.fromTopup]).toEqual([6, 0, 6, 0]);
    const c = await spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now); // 4 left in the day, 2 from the wallet
    expect([c!.fromDaily, c!.fromTopup]).toEqual([4, 2]);
    expect(await getCreditStatus(user.id, now)).toMatchObject({ dailyUsed: 16, dailyLeft: 0, topupBalance: 8, totalAvailable: 8 });

    // 8 left in the wallet: a 6-credit spend works, then 2 are not enough for another 6 and nothing is taken.
    await spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now);
    await expect(spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now)).rejects.toBeInstanceOf(CreditLimitError);
    expect((await getCreditStatus(user.id, now)).topupBalance).toBe(2);
  });

  it('renews the allowance the next Tbilisi day but keeps the wallet', async () => {
    const user = await createUser();
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 5 } });
    const today = new Date('2026-11-30T10:00:00Z');
    for (let i = 0; i < 16; i += 1) await spendCredits(user.id, 'cnc-dxf.vector', 'cnc-dxf', today);
    await expect(spendCredits(user.id, 'cnc-dxf.ai-portrait', 'cnc-dxf', today)).resolves.toMatchObject({ fromDaily: 0, fromTopup: 5 }); // the wallet pays
    await expect(spendCredits(user.id, 'cnc-dxf.vector', 'cnc-dxf', today)).rejects.toBeInstanceOf(CreditLimitError);
    const tomorrow = new Date('2026-11-30T20:00:01Z');
    expect(await getCreditStatus(user.id, tomorrow)).toMatchObject({ dailyUsed: 0, dailyLeft: 16, topupBalance: 0 });
    await expect(spendCredits(user.id, 'cnc-dxf.ai-portrait', 'cnc-dxf', tomorrow)).resolves.toMatchObject({ fromDaily: 5, fromTopup: 0 });
  });

  it('tells the caller how long until the renewal when the limit is hit', async () => {
    const user = await createUser();
    const now = new Date('2026-11-30T19:00:00Z'); // 23:00 Tbilisi
    for (let i = 0; i < 16; i += 1) await spendCredits(user.id, 'cnc-dxf.vector', null, now);
    const err = await spendCredits(user.id, 'cnc-dxf.vector', null, now).catch((e) => e);
    expect(err).toBeInstanceOf(CreditLimitError);
    expect(err).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: 1, available: 0, resetsInSeconds: 3600 });
  });

  it('never lets parallel requests spend more than the allowance', async () => {
    const user = await createUser();
    const now = new Date('2026-11-30T10:00:00Z');
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => spendCredits(user.id, 'mentor.escalation', 'course-mentor', now))); // 3 credits each
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5); // 5 x 3 = 15 of 16
    expect((await getCreditStatus(user.id, now)).dailyUsed).toBe(15);
  });

  it('a free action costs nothing and writes nothing', async () => {
    const user = await createUser();
    expect(await spendCredits(user.id, 'mentor.opening')).toBeNull();
    expect(await prisma.aiCreditLedger.count({ where: { userId: user.id } })).toBe(0);
  });
});

describe('refunds', () => {
  it('give the credits back to where they came from, once', async () => {
    const user = await createUser();
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 10 } });
    const now = new Date();
    for (let i = 0; i < 2; i += 1) await spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now); // 12 daily
    const mixed = (await spendCredits(user.id, 'educator.essay-grade', 'educator-hub', now))!; // 4 daily + 2 wallet
    expect(await refundCredits(mixed.ledgerId)).toBe(true);
    expect(await refundCredits(mixed.ledgerId)).toBe(false); // idempotent
    expect(await getCreditStatus(user.id, now)).toMatchObject({ dailyUsed: 12, topupBalance: 10 });
  });
});

describe('who is metered', () => {
  it('only holders of a PAID pass: not admins, trials or users without one', async () => {
    const plain = await createUser();
    expect(await spendCreditsIfMetered(plain.id, 'educator.essay-grade', 'educator-hub')).toBeNull();
    const holder = await createUser();
    await grantPaidPass(holder.id);
    expect(await hasPaidToolPass(holder.id)).toBe(true);
    expect(await spendCreditsIfMetered(holder.id, 'educator.essay-grade', 'educator-hub')).toMatchObject({ credits: 6 });
    // An admin-given grant (no payment note) is not the paid pass.
    const granted = await createUser();
    await prisma.accessGrant.create({ data: { userId: granted.id, resourceType: 'DIGITAL_TOOL', resourceId: 'educator-hub', expiresAt: new Date(Date.now() + 86_400_000), note: 'gift', createdById: granted.id } });
    expect(await hasPaidToolPass(granted.id)).toBe(false);
  });
});

describe('top-ups', () => {
  it('add their credits to the wallet exactly once', async () => {
    const user = await createUser();
    const topup = await prisma.aiCreditTopup.create({ data: { userId: user.id, packId: 'credits-10', credits: 150, amountTetri: 1000 } });
    expect(await completeAiCreditTopup(topup.id)).toBe(true);
    expect(await completeAiCreditTopup(topup.id)).toBe(false);
    expect((await getCreditStatus(user.id)).topupBalance).toBe(150);
    expect(await prisma.aiCreditLedger.count({ where: { userId: user.id, kind: 'TOPUP' } })).toBe(1);
  });
});

describe('access middleware', () => {
  let server: Server;
  let base: string;
  let currentUserId = '';
  beforeAll(async () => {
    const app = express();
    app.use((req, _res, next) => { (req as any).user = { id: currentUserId, email: 'x@example.test', role: 'Student' }; next(); });
    app.post('/grade', requireDigitalToolAccess('educator-hub', { credits: 'educator.essay-grade' }), (req, res) => { res.status(req.query.fail ? 500 : 200).json({ ok: true }); });
    server = await new Promise<Server>((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });

  it('charges a pass holder, refunds a failed request and answers 429 with the renewal time when short', async () => {
    const user = await createUser();
    await grantPaidPass(user.id);
    currentUserId = user.id;
    expect((await fetch(`${base}/grade`, { method: 'POST' })).status).toBe(200);
    expect((await getCreditStatus(user.id)).dailyUsed).toBe(6);
    expect((await fetch(`${base}/grade?fail=1`, { method: 'POST' })).status).toBe(500);
    await new Promise((resolve) => setTimeout(resolve, 200)); // the refund runs after the response is sent
    expect((await getCreditStatus(user.id)).dailyUsed).toBe(6);

    await fetch(`${base}/grade`, { method: 'POST' }); // 12
    const blocked = await fetch(`${base}/grade`, { method: 'POST' }); // 4 left + empty wallet
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: 6, available: 4 });
  });
});
