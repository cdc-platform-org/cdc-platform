/**
 * Gift cards paid through Stripe: the checkout route validates the amount like
 * BOG does, and a card is minted + emailed ONLY once Stripe confirms the
 * payment — never for an unpaid / cancelled / mismatching session, and never
 * twice for a repeated webhook. Real test DB; Stripe and email are mocked.
 */
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { randomUUID } from 'crypto';
import jwt from 'jsonwebtoken';
import Stripe from 'stripe';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import stripePaymentsRouter, { applyStripePaymentResult, markStripeCheckoutExpired, revokeGiftCardForStripeIntent } from '../stripePayments';
import { errorHandler } from '../../middleware/errorHandler';
import { StripeNotConfiguredError, createStripeCheckoutSession } from '../../services/payments/stripePaymentService';

const mockSendGiftCardEmail = jest.fn();
const mockSendDelivered = jest.fn();
const mockSendBuyerCopy = jest.fn();
jest.mock('../../services/integrations/emailService', () => ({
  ...jest.requireActual('../../services/integrations/emailService'),
  sendGiftCardEmail: (...a: unknown[]) => mockSendGiftCardEmail(...a),
  sendGiftCardDeliveredToBuyerEmail: (...a: unknown[]) => mockSendDelivered(...a),
  sendGiftCardToBuyerEmail: (...a: unknown[]) => mockSendBuyerCopy(...a),
}));
jest.mock('../../services/payments/stripePaymentService', () => ({
  ...jest.requireActual('../../services/payments/stripePaymentService'),
  createStripeCheckoutSession: jest.fn(),
}));

let server: Server;
let baseUrl: string;
let requestNumber = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/payments/stripe', stripePaymentsRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(createStripeCheckoutSession).mockImplementation(async () => ({ stripeSessionId: `cs_test_${randomUUID()}`, checkoutUrl: 'https://payments.example.test/stripe' }));
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  await prisma.$disconnect();
});

type User = Awaited<ReturnType<typeof createUser>>;
function post(path: string, user: User, body: unknown) {
  const token = jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
  return fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.51.100.${++requestNumber}`, Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

const card = (over: Record<string, unknown> = {}) => ({
  amountGel: 300, senderName: 'ნინო', recipientName: 'გიორგი', recipientEmail: 'giorgi@example.com', design: 'classic', ...over,
});

async function startCheckout(buyer: User, body: Record<string, unknown> = card(), currency?: string) {
  const res = await post('/payments/stripe/checkout/gift-card', buyer, { ...body, ...(currency ? { currency } : {}) });
  return { res, json: (await res.json()) as { paymentId?: string; giftCardId?: string; redirectUrl?: string; message?: string } };
}

const sessionFor = (payment: { amount: number; currency: string }, over: Record<string, unknown> = {}) =>
  ({ payment_status: 'paid', payment_intent: 'pi_gift', amount_total: payment.amount, currency: payment.currency.toLowerCase(), ...over }) as unknown as Stripe.Checkout.Session;

describe('Stripe gift card checkout', () => {
  it('creates a pending card + payment and charges the face value in USD (300 GEL = 30000 tetri -> cents at the FX rate)', async () => {
    const buyer = await createUser();
    const { res, json } = await startCheckout(buyer);
    expect(res.status).toBe(201);
    expect(json.redirectUrl).toBe('https://payments.example.test/stripe');

    const payment = await prisma.stripePayment.findUniqueOrThrow({ where: { id: json.paymentId! } });
    expect(payment).toMatchObject({ purpose: 'GIFT_CARD', status: 'PENDING', referenceId: json.giftCardId, amountGel: 30000, currency: 'USD' });
    expect(payment.amount).toBe(Math.round(30000 * Number(process.env.STRIPE_GEL_TO_USD_RATE || '0.36')));
    const gift = await prisma.giftCard.findUniqueOrThrow({ where: { id: json.giftCardId! } });
    expect(gift).toMatchObject({ status: 'PENDING_PAYMENT', amount: 30000, promoCodeId: null, purchaserId: buyer.id });
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
    expect(jest.mocked(createStripeCheckoutSession).mock.calls[0][0].expiresAt).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });

  it('supports EUR and enforces the same 20-5000 GEL range as BOG', async () => {
    const buyer = await createUser();
    expect((await startCheckout(buyer, card(), 'eur')).res.status).toBe(201);
    expect(jest.mocked(createStripeCheckoutSession).mock.calls[0][0].currency).toBe('eur');
    for (const amountGel of [19.99, 5000.01, 0, -5, 50.123]) {
      const { res } = await startCheckout(buyer, card({ amountGel }));
      expect(res.status).toBe(400);
    }
    expect((await startCheckout(buyer, card({ amountGel: 5000 }))).res.status).toBe(201);
    expect((await startCheckout(buyer, card({ amountGel: 20 }))).res.status).toBe(201);
  });

  it('drops the card when the gateway cannot create a session', async () => {
    jest.mocked(createStripeCheckoutSession).mockRejectedValueOnce(new Error('stripe down'));
    const buyer = await createUser();
    const { res } = await startCheckout(buyer);
    expect(res.status).toBe(502);
    const cards = await prisma.giftCard.findMany({ where: { purchaserId: buyer.id } });
    expect(cards).toHaveLength(1);
    expect(cards[0].status).toBe('CANCELLED');
    const payment = await prisma.stripePayment.findFirstOrThrow({ where: { userId: buyer.id, purpose: 'GIFT_CARD' } });
    expect(payment.status).toBe('FAILED'); // a PENDING row with no session would never be resolved by reconciliation
  });

  it('answers 501 and drops the card when Stripe is not configured', async () => {
    jest.mocked(createStripeCheckoutSession).mockRejectedValueOnce(new StripeNotConfiguredError());
    const buyer = await createUser();
    const { res } = await startCheckout(buyer);
    expect(res.status).toBe(501);
    const cards = await prisma.giftCard.findMany({ where: { purchaserId: buyer.id } });
    expect(cards.map((c) => c.status)).toEqual(['CANCELLED']);
  });
});

describe('Stripe gift card fulfilment', () => {
  async function pending(body: Record<string, unknown> = card()) {
    const buyer = await createUser();
    const { json } = await startCheckout(buyer, body);
    const payment = await prisma.stripePayment.findUniqueOrThrow({ where: { id: json.paymentId! } });
    return { buyer, payment, giftCardId: json.giftCardId! };
  }

  it('a confirmed payment mints exactly one GIFT code (365 days), emails once, and repeated events change nothing', async () => {
    const { buyer, payment, giftCardId } = await pending();
    await applyStripePaymentResult(payment.id, sessionFor(payment), { type: 'checkout.session.completed' });
    await applyStripePaymentResult(payment.id, sessionFor(payment), { type: 'checkout.session.completed' });
    await Promise.all([
      applyStripePaymentResult(payment.id, sessionFor(payment), { type: 'dup-1' }),
      applyStripePaymentResult(payment.id, sessionFor(payment), { type: 'dup-2' }),
    ]);

    const gift = await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId }, include: { promoCode: true } });
    expect(gift.status).toBe('DELIVERED');
    expect(gift.promoCode).toMatchObject({ isGiftCard: true, discountAmount: 30000, isActive: true });
    expect(gift.promoCode!.code).toMatch(/^GIFT-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const days = (gift.promoCode!.expiresAt!.getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(364);
    expect(days).toBeLessThanOrEqual(365);
    expect(await prisma.promoCode.count({ where: { giftCard: { purchaserId: buyer.id } } })).toBe(1);
    expect((await prisma.stripePayment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('COMPLETED');
    expect(mockSendGiftCardEmail).toHaveBeenCalledTimes(1);
    expect(mockSendGiftCardEmail.mock.calls[0][0]).toMatchObject({ to: 'giorgi@example.com', code: gift.promoCode!.code, amountTetri: 30000 });
    expect(mockSendDelivered).toHaveBeenCalledTimes(1);
    expect(mockSendBuyerCopy).not.toHaveBeenCalled();
  });

  it('"send it to me": the buyer gets the card in their own inbox, the recipient nothing', async () => {
    const { buyer, payment } = await pending(card({ recipientEmail: null }));
    await applyStripePaymentResult(payment.id, sessionFor(payment), {});
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
    expect(mockSendBuyerCopy).toHaveBeenCalledTimes(1);
    expect(mockSendBuyerCopy.mock.calls[0][0]).toMatchObject({ to: buyer.email });
  });

  it('an unpaid session (async method still processing) neither mints nor emails', async () => {
    const { payment, giftCardId } = await pending();
    await applyStripePaymentResult(payment.id, sessionFor(payment, { payment_status: 'unpaid' }), {});
    expect((await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId } })).status).toBe('PENDING_PAYMENT');
    expect((await prisma.stripePayment.findUniqueOrThrow({ where: { id: payment.id } })).status).toBe('PENDING');
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
  });

  it('a session whose amount or currency differs from the order is never fulfilled', async () => {
    const { payment, giftCardId } = await pending();
    await applyStripePaymentResult(payment.id, sessionFor(payment, { amount_total: payment.amount - 1 }), {});
    await applyStripePaymentResult(payment.id, sessionFor(payment, { currency: 'eur' }), {});
    const gift = await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId } });
    expect(gift.status).toBe('PENDING_PAYMENT');
    expect(gift.promoCodeId).toBeNull();
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
  });

  it('an expired / cancelled checkout cancels the card and a late "paid" replay cannot revive it', async () => {
    const { payment, giftCardId } = await pending();
    await markStripeCheckoutExpired(payment.id, { type: 'checkout.session.expired' });
    expect((await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId } })).status).toBe('CANCELLED');
    await applyStripePaymentResult(payment.id, sessionFor(payment), {});
    const gift = await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId } });
    expect(gift.status).toBe('CANCELLED');
    expect(gift.promoCodeId).toBeNull();
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
  });

  it('a card scheduled for a later day is minted now but emailed only when due', async () => {
    const later = new Date(Date.now() + 5 * 86400000).toISOString();
    const { payment, giftCardId } = await pending(card({ deliverAt: later }));
    await applyStripePaymentResult(payment.id, sessionFor(payment), {});
    const gift = await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId } });
    expect(gift.status).toBe('SCHEDULED');
    expect(gift.promoCodeId).not.toBeNull();
    expect(mockSendGiftCardEmail).not.toHaveBeenCalled();
  });

  it('a refund or dispute on the Stripe payment switches the code off; unrelated intents do nothing', async () => {
    const intent = `pi_${randomUUID()}`;
    const { payment, giftCardId } = await pending();
    await applyStripePaymentResult(payment.id, sessionFor(payment, { payment_intent: intent }), {});
    const gift = await prisma.giftCard.findUniqueOrThrow({ where: { id: giftCardId }, include: { promoCode: true } });
    expect(gift.promoCode!.isActive).toBe(true);
    expect(await revokeGiftCardForStripeIntent('pi_unknown')).toBe(false);
    expect(await revokeGiftCardForStripeIntent(null)).toBe(false);
    expect(await revokeGiftCardForStripeIntent(intent)).toBe(true);
    expect((await prisma.promoCode.findUniqueOrThrow({ where: { id: gift.promoCodeId! } })).isActive).toBe(false);
  });
});
