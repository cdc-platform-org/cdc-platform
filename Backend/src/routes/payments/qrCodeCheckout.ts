import crypto from "crypto";
import { Router, Request, Response } from "express";
import { prisma } from "../../lib/prisma";
import { authenticate } from "../../middleware/auth";
import { paymentModelForPurpose } from "../../services/payments/paymentModel";
import { CALLBACK_URL, checkoutLang, createBogOrderOrRespond, resultRedirects } from "./shared";

const router = Router();

// Free for all signed-in users until April 1, 2027 (Tbilisi time +04:00)
export const QR_PAID_STARTS_AT = new Date("2027-04-01T00:00:00+04:00");
const QR_PRICE_TETRI = 100; // 1.00 GEL
const QR_REF_UNUSED = "qr-single-code";
const QR_REF_USED = "qr-single-code:used";

export function isQrFreePeriod(now = new Date()): boolean {
  return now.getTime() < QR_PAID_STARTS_AT.getTime();
}

router.get("/qr-code/status", authenticate, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const requester = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { adminRole: true } }); const isAdmin = Boolean(requester?.adminRole);
  const freePeriod = isQrFreePeriod();

  const availableCredits = await prisma.bogPayment.count({
    where: {
      userId,
      purpose: 'AI_TOOL_SUBSCRIPTION',
      referenceId: QR_REF_UNUSED,
      status: "COMPLETED",
    },
  });

  res.json({
    isFreePeriod: freePeriod || isAdmin,
    freeUntil: QR_PAID_STARTS_AT.toISOString(),
    priceTetri: QR_PRICE_TETRI,
    availableCredits,
  });
});

router.post("/qr-code/checkout", authenticate, async (req: Request, res: Response) => {
  const userId = req.user!.id;

  const payment = await prisma.bogPayment.create({
    data: {
      bogOrderId: `pending-${crypto.randomUUID()}`,
      userId,
      purpose: 'AI_TOOL_SUBSCRIPTION',
      paymentModel: paymentModelForPurpose('AI_TOOL_SUBSCRIPTION'),
      referenceId: QR_REF_UNUSED,
      amount: QR_PRICE_TETRI,
      currency: "GEL",
      status: "PENDING",
    },
  });

  const { successRedirectUrl, failRedirectUrl } = resultRedirects(payment.id, req);
  const order = await createBogOrderOrRespond(res, {
    externalOrderId: payment.id,
    amount: QR_PRICE_TETRI,
    currency: "GEL",
    basketItemName: "LEGO QR Code (Lifetime)",
    callbackUrl: CALLBACK_URL,
    successRedirectUrl,
    failRedirectUrl,
    lang: checkoutLang(req),
  });

  if (!order) return;

  await prisma.bogPayment.update({
    where: { id: payment.id },
    data: { bogOrderId: order.bogOrderId, redirectUrl: order.redirectUrl },
  });

  res.status(201).json({ paymentId: payment.id, redirectUrl: order.redirectUrl });
});

router.post("/qr-code/consume", authenticate, async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const requester = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { adminRole: true } }); const isAdmin = Boolean(requester?.adminRole);

  if (isAdmin || isQrFreePeriod()) {
    return res.json({ allowed: true, reason: "FREE_PERIOD" });
  }

  const unused = await prisma.bogPayment.findFirst({
    where: {
      userId,
      purpose: 'AI_TOOL_SUBSCRIPTION',
      referenceId: QR_REF_UNUSED,
      status: "COMPLETED",
    },
    orderBy: { createdAt: "asc" },
  });

  if (!unused) {
    return res.status(402).json({
      allowed: false,
      code: "PAYMENT_REQUIRED",
      priceTetri: QR_PRICE_TETRI,
      message: "Payment of 1 GEL is required to download this QR code.",
    });
  }

  await prisma.bogPayment.update({
    where: { id: unused.id },
    data: { referenceId: QR_REF_USED },
  });

  const remaining = await prisma.bogPayment.count({
    where: {
      userId,
      purpose: 'AI_TOOL_SUBSCRIPTION',
      referenceId: QR_REF_UNUSED,
      status: "COMPLETED",
    },
  });

  res.json({ allowed: true, reason: "PAID_CREDIT", remaining });
});

export default router;
