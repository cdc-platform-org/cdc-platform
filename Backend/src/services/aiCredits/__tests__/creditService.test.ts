// AI-tool credits: 80 credits per paid 30-day pass period (no rollover), spending order (period allowance
// first, soonest-ending period first, then the wallet), all-or-nothing spends under concurrency, refunds,
// who is metered, top-up fulfilment, and the access middleware.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { AI_TOOL_PAYMENT_NOTE } from '../../../config/aiToolSubscriptions';
import { MONTHLY_CREDITS, TOOL_CREDIT_COSTS, TOPUP_PACKS, creditCostOf } from '../creditCosts';
import { CreditLimitError, getCreditStatus, hasPaidToolPass, refundCredits, spendCredits, spendCreditsIfMetered } from '../creditService';
import { completeAiCreditTopup } from '../topupService';
import { requireDigitalToolAccess } from '../../marketplace/digitalToolAccessService';

const DAY = 86_400_000;

/** A paid 30-day period starting at `startsAt` (default: just now). Returns the grant id (the period key). */
async function grantPaidPass(userId: string, toolKey = 'educator-hub', startsAt = new Date(Date.now() - 1000), days = 30) {
  const grant = await prisma.accessGrant.create({ data: { userId, resourceType: 'DIGITAL_TOOL', resourceId: toolKey, startsAt, expiresAt: new Date(startsAt.getTime() + days * DAY), note: `${AI_TOOL_PAYMENT_NOTE}test-${userId}-${startsAt.getTime()}-${toolKey}`, createdById: userId } });
  return grant.id;
}

/** Uses up `credits` of the user's current allowance without going through 80 tiny spends. */
async function burn(userId: string, periodKey: string, credits: number) {
  await prisma.aiCreditLedger.create({ data: { userId, kind: 'SPEND', credits, fromAllowance: credits, periodKey } });
}

afterAll(async () => { await prisma.$disconnect(); });

describe('price list', () => {
  it('has the approved numbers', () => {
    expect(MONTHLY_CREDITS).toBe(80);
    expect(TOPUP_PACKS.map((p) => [p.priceTetri, p.credits])).toEqual([[500, 75], [1000, 150], [1500, 225]]);
    expect(creditCostOf('mentor.message') + creditCostOf('mentor.escalation')).toBe(4); // a gpt-4o mentor message
    expect(creditCostOf('educator.essay-grade')).toBe(6);
    expect(creditCostOf('cnc-dxf.vector')).toBe(1); // "generate"
    expect(creditCostOf('cnc-dxf.ai-portrait')).toBe(5); // "generate-ai"
    expect(creditCostOf('mentor.opening')).toBe(0);
    for (const credits of Object.values(TOOL_CREDIT_COSTS)) expect(Number.isInteger(credits) && credits >= 0).toBe(true);
  });

  it('keeps every top-up pack at 15 credits per GEL (about 85% margin at 1 tetri of cost per credit)', () => {
    for (const pack of TOPUP_PACKS) expect(pack.credits / (pack.priceTetri / 100)).toBe(15);
  });
});

describe('spending', () => {
  it("uses the period's allowance first, then the wallet, and refuses a spend it cannot pay in full", async () => {
    const user = await createUser();
    const period = await grantPaidPass(user.id);
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 10 } });
    await burn(user.id, period, 68); // 12 left

    const a = await spendCredits(user.id, 'educator.essay-grade', 'educator-hub'); // 6
    expect([a!.fromAllowance, a!.fromTopup]).toEqual([6, 0]);
    const c = await spendCredits(user.id, 'educator.essay-grade', 'educator-hub');
    expect([c!.fromAllowance, c!.fromTopup]).toEqual([6, 0]);
    const d = await spendCredits(user.id, 'cnc-dxf.ai-portrait', 'cnc-dxf'); // allowance gone: all 5 from the wallet
    expect([d!.fromAllowance, d!.fromTopup]).toEqual([0, 5]);
    expect(await getCreditStatus(user.id)).toMatchObject({ monthlyLimit: 80, monthlyUsed: 80, monthlyLeft: 0, topupBalance: 5, totalAvailable: 5 });

    // 5 left in the wallet: a 6-credit spend is refused and nothing is taken.
    await expect(spendCredits(user.id, 'educator.essay-grade', 'educator-hub')).rejects.toBeInstanceOf(CreditLimitError);
    expect((await getCreditStatus(user.id)).topupBalance).toBe(5);
  });

  it('splits one spend over the period and the wallet', async () => {
    const user = await createUser();
    const period = await grantPaidPass(user.id);
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 10 } });
    await burn(user.id, period, 78); // 2 left
    await expect(spendCredits(user.id, 'cnc-dxf.ai-portrait', 'cnc-dxf')).resolves.toMatchObject({ fromAllowance: 2, fromTopup: 3 });
  });

  it('does not roll over: a renewal starts at 80 and the old period\'s leftovers are gone; the wallet stays', async () => {
    const user = await createUser();
    const start = new Date(Date.now() - 29 * DAY);
    const first = await grantPaidPass(user.id, 'educator-hub', start);
    await grantPaidPass(user.id, 'educator-hub', new Date(start.getTime() + 30 * DAY)); // renewal, queued after the first
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 5 } });
    await burn(user.id, first, 30); // 50 unused in the first period

    const now = new Date();
    expect(await getCreditStatus(user.id, now)).toMatchObject({ monthlyLimit: 80, monthlyLeft: 50, renewsAtPeriodEnd: true });
    const afterRenewal = new Date(start.getTime() + 30 * DAY + 1000);
    expect(await getCreditStatus(user.id, afterRenewal)).toMatchObject({ monthlyLimit: 80, monthlyUsed: 0, monthlyLeft: 80, topupBalance: 5, renewsAtPeriodEnd: false });
    // After the last paid period: no allowance at all, only the wallet.
    const afterAll = new Date(start.getTime() + 60 * DAY + 1000);
    expect(await getCreditStatus(user.id, afterAll)).toMatchObject({ metered: false, monthlyLimit: 0, monthlyLeft: 0, topupBalance: 5, periodEndsAt: null });
  });

  it('two tool passes bring 80 each; the period ending soonest is spent first, and one spend can span both', async () => {
    const user = await createUser();
    const soon = await grantPaidPass(user.id, 'educator-hub', new Date(Date.now() - 20 * DAY));
    const later = await grantPaidPass(user.id, 'english-tutor');
    await burn(user.id, soon, 77); // 3 left in the soon-ending period
    expect(await getCreditStatus(user.id)).toMatchObject({ monthlyLimit: 160, monthlyLeft: 83 });
    const spend = (await spendCredits(user.id, 'cnc-dxf.ai-portrait', 'cnc-dxf'))!; // 3 from `soon`, 2 from `later`
    expect([spend.fromAllowance, spend.fromTopup]).toEqual([5, 0]);
    const rows = await prisma.aiCreditLedger.findMany({ where: { userId: user.id, kind: { in: ['SPEND', 'SPEND_PART'] }, action: 'cnc-dxf.ai-portrait' } });
    expect(rows.map((r) => [r.periodKey, r.fromAllowance]).sort()).toEqual([[later, 2], [soon, 3]].sort());
    expect(await refundCredits(spend.ledgerId)).toBe(true);
    expect(await getCreditStatus(user.id)).toMatchObject({ monthlyLeft: 83 });
  });

  it('tells the caller when the period ends when the limit is hit', async () => {
    const user = await createUser();
    const period = await grantPaidPass(user.id);
    await burn(user.id, period, 80);
    const err = await spendCredits(user.id, 'cnc-dxf.vector', null).catch((e) => e);
    expect(err).toBeInstanceOf(CreditLimitError);
    expect(err).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: 1, available: 0 });
    expect(err.periodEndsAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
  });

  it('never lets parallel requests spend more than the allowance', async () => {
    const user = await createUser();
    const period = await grantPaidPass(user.id);
    await burn(user.id, period, 64); // 16 left
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => spendCredits(user.id, 'mentor.escalation', 'course-mentor'))); // 3 credits each
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(5); // 5 x 3 = 15 of 16
    expect((await getCreditStatus(user.id)).monthlyUsed).toBe(79);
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
    const period = await grantPaidPass(user.id);
    await prisma.aiCreditWallet.create({ data: { userId: user.id, topupBalance: 10 } });
    await burn(user.id, period, 76); // 4 left
    const mixed = (await spendCredits(user.id, 'educator.essay-grade', 'educator-hub'))!; // 4 allowance + 2 wallet
    expect([mixed.fromAllowance, mixed.fromTopup]).toEqual([4, 2]);
    expect(await refundCredits(mixed.ledgerId)).toBe(true);
    expect(await refundCredits(mixed.ledgerId)).toBe(false); // idempotent
    expect(await getCreditStatus(user.id)).toMatchObject({ monthlyUsed: 76, topupBalance: 10 });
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

  it('charges a pass holder, refunds a failed request and answers 429 with the period end when short', async () => {
    const user = await createUser();
    await grantPaidPass(user.id);
    currentUserId = user.id;
    expect((await fetch(`${base}/grade`, { method: 'POST' })).status).toBe(200);
    expect((await getCreditStatus(user.id)).monthlyUsed).toBe(6);
    expect((await fetch(`${base}/grade?fail=1`, { method: 'POST' })).status).toBe(500);
    await new Promise((resolve) => setTimeout(resolve, 200)); // the refund runs after the response is sent
    expect((await getCreditStatus(user.id)).monthlyUsed).toBe(6);

    const period = await prisma.accessGrant.findFirstOrThrow({ where: { userId: user.id } });
    await burn(user.id, period.id, 70); // 76 used, 4 left
    const blocked = await fetch(`${base}/grade`, { method: 'POST' }); // 4 left + empty wallet
    expect(blocked.status).toBe(429);
    const body = await blocked.json() as { periodEndsAt: string };
    expect(body).toMatchObject({ code: 'CREDITS_EXHAUSTED', needed: 6, available: 4 });
    expect(new Date(body.periodEndsAt).getTime()).toBe(period.expiresAt!.getTime());
  });
});
