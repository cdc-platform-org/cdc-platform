/**
 * Express router mounted at `/api/promos` (see server.ts).
 * Endpoints:
 *   POST /validate
 */
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { authenticate } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { findValidPromoCode, computePromoPrice, resolveTargetPrice, PromoCodeError, CouponTargetNotFoundError } from '../services/payments/couponService';

const router = Router();

// Every call answers "does this code exist / is it valid for X" — without a cap a signed-in account can enumerate codes
// (and gift-card codes) at full speed. Keyed by user, so a classroom behind one IP is not throttled together.
const validateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 30, keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });

const validateSchema = z.object({
  code: z.string().trim().min(1).max(40),
  targetType: z.enum(['COURSE', 'LIVE_TRAINING', 'DIGITAL_PRODUCT', 'AI_TOOL', 'CHILDRENS_BOOK']),
  targetId: z.string().trim().min(1),
});

router.post('/validate', authenticate, validateLimit, async (req: Request, res: Response) => {
  const result = validateSchema.safeParse(req.body);
  if (!result.success) return res.status(400).json({ errors: result.error.issues });
  const { code, targetType, targetId } = result.data;

  try {
    const promo = await findValidPromoCode(code, targetType, targetId);
    const { currentPrice, originalPrice } = await resolveTargetPrice(targetType, targetId);
    const discountedAmount = computePromoPrice(currentPrice, originalPrice, promo);

    res.json({
      data: {
        code: promo.code,
        discountPercent: promo.discountPercent,
        discountAmount: promo.discountAmount,
        originalAmount: currentPrice,
        discountedAmount,
      },
    });
  } catch (err) {
    if (err instanceof PromoCodeError) return res.status(400).json({ message: err.message });
    if (err instanceof CouponTargetNotFoundError) return res.status(404).json({ message: err.message });
    throw err;
  }
});

export default router;
