/**
 * Service (payments, billing & escrow).
 * Exports: CouponTargetType, PromoCodeError, PROMO_TARGET_MISMATCH_MESSAGE,
 * CHILDRENS_BOOK_PROMO_TARGET_ID, GIFT_CARD_EMPTY_MESSAGE, giftCardAmountOf, findValidPromoCode,
 * computeDiscount, computePromoPrice, CouponTargetNotFoundError, resolveTargetPrice,
 * quotePromoToCheckout, claimPromoRedemption, applyPromoToCheckout, rejectGiftCardCode.
 */
import { prisma } from '../../lib/prisma';
import { PromoCode, CouponApplicableType, Prisma } from '@prisma/client';
import { getCurrentPrice } from '../learning/coursePricing';
import { getCurrentProductPrice } from '../marketplace/productPricing';
import { getCurrentLiveTrainingPrice } from '../learning/liveTrainingPricing';
import { TUTOR_SUBSCRIPTION_PRICE_GEL } from '../educator/englishTutorSubscriptionService';
import { EDUCATOR_VIP_PRICE_GEL } from '../educator/educatorVipService';
import { BUSINESS_AI_PRICE_GEL } from '../ai/agentSubscriptionService';
import { calculateBookPrice } from '../childrensBook/bookStateService';
import { calculateTotalBookPrice } from '../childrensBook/bookNarrationService';
import { ANIMATION_PRICE_TETRI } from '../childrensBook/bookAnimationPlan';
import { findColoringPack } from '../coloringPages/coloringPacks';
import { AI_SUBSCRIPTION_TOOLS, AI_TOOL_MONTHLY_PRICE_MINOR } from '../../config/aiToolSubscriptions';
import { MENTOR_PASS_PRICE_MINOR, MENTOR_PASS_PROMO_TARGET, MENTOR_PASS_TIERS } from '../../config/courseMentorPricing';

// ============================================================
// Universal promo-code validation/pricing — the single place every checkout
// route (course, live training, digital product, the flat-price AI-tool
// subscriptions) and the admin Coupons panel go through, so the targeting
// rule and the discount math can never drift out of sync between them.
// ============================================================

export type CouponTargetType = Exclude<CouponApplicableType, 'ALL'>;

export class PromoCodeError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = 'PromoCodeError';
  }
}

// Exact copy the user-facing UI must show verbatim on a type/target
// mismatch — validated in routes/promos.ts, not re-derived per caller.
export const PROMO_TARGET_MISMATCH_MESSAGE = 'ეს პრომო კოდი არ ვრცელდება არჩეულ პროდუქტზე';

// Every BookProject is a one-off, per-buyer item, so a Children's Book code
// can't sensibly name a specific bookId. It targets the whole product line
// through this one fixed id instead (the same way AI_TOOL uses
// 'english-tutor'), while the actual targetId passed around at checkout/
// validate time is still the real bookId, used only to price it.
export const CHILDRENS_BOOK_PROMO_TARGET_ID = 'childrens-book';

export const GIFT_CARD_EMPTY_MESSAGE = 'ამ სასაჩუქრე ბარათზე ნაშთი აღარ არის.';

// How much gift-card balance a quoted checkout will spend, keyed by the
// exact PromoCode object quotePromoToCheckout returned. claimPromoRedemption
// reads it to decrement the balance atomically, and giftCardAmountOf() lets
// the checkout route record it on the BogPayment row (so a failed payment
// can give it back — see giftCardService.releaseGiftCardHold).
const giftCardHolds = new WeakMap<PromoCode, number>();

export function giftCardAmountOf(promo: PromoCode | null | undefined): number {
  return promo ? giftCardHolds.get(promo) ?? 0 : 0;
}

function promoMatchTargetId(targetType: CouponTargetType, targetId: string): string {
  if (targetType === 'CHILDRENS_BOOK') return CHILDRENS_BOOK_PROMO_TARGET_ID;
  // Coloring credit packs are quoted per pack ('coloring-pages:pack-10') but
  // a promo is scoped to the tool as a whole.
  if (targetType === 'AI_TOOL' && targetId.startsWith(`${COLORING_PROMO_TARGET_ID}:`)) return COLORING_PROMO_TARGET_ID;
  return targetId;
}

export const COLORING_PROMO_TARGET_ID = 'coloring-pages';

// Re-validated at checkout time (never trusting whatever discountedAmount
// the client saw from a prior POST /promos/validate call), same posture the
// pre-existing course-only flow already had. Throws PromoCodeError with a
// message safe to show the user directly.
export async function findValidPromoCode(rawCode: string, targetType: CouponTargetType, targetId: string, allowReservedUse = false): Promise<PromoCode> {
  const code = rawCode.trim().toUpperCase();
  const promo = await prisma.promoCode.findUnique({ where: { code } });
  if (!promo) throw new PromoCodeError('Invalid promo code.');
  if (!promo.isActive) throw new PromoCodeError('This promo code is no longer active.');
  if (promo.expiresAt && promo.expiresAt <= new Date()) throw new PromoCodeError('This promo code has expired.');
  if (!allowReservedUse && promo.maxUses != null && promo.currentUses >= promo.maxUses) throw new PromoCodeError('This promo code has reached its usage limit.');
  if (promo.isGiftCard && (promo.discountAmount ?? 0) <= 0) throw new PromoCodeError(GIFT_CARD_EMPTY_MESSAGE);
  if (promo.applicableType !== 'ALL') {
    if (promo.applicableType !== targetType || !promo.applicableTargetIds.includes(promoMatchTargetId(targetType, targetId))) {
      throw new PromoCodeError(PROMO_TARGET_MISMATCH_MESSAGE);
    }
  }
  return promo;
}

// Plain arithmetic — percent OR a fixed minor-units amount off, never both
// (a promo is only ever created with one of the two set; see
// adminCoupons.ts's own schema).
export function computeDiscount(promo: { discountPercent: number | null; discountAmount: number | null }, amount: number): number {
  if (promo.discountPercent) return Math.round(amount * (1 - promo.discountPercent / 100));
  if (promo.discountAmount) return Math.max(0, amount - promo.discountAmount);
  return amount;
}

// The actual checkout pricing rule: the discount is always computed against
// the item's true original price, never an already-discounted sale price
// (no stacking), and the customer is charged whichever is LOWER — the promo
// price, or whatever the item's own active sale price already is. Same
// rule coursePricing.ts's pre-existing computeCoursePriceWithPromo already
// enforced for courses; generalized here for every product type.
export function computePromoPrice(currentPrice: number, originalPrice: number, promo: { discountPercent: number | null; discountAmount: number | null; isGiftCard?: boolean }): number {
  // A gift card is prepaid money, not a discount: it pays down whatever the
  // item costs right now (sale price included), never below zero.
  if (promo.isGiftCard) return Math.max(0, currentPrice - Math.max(0, promo.discountAmount ?? 0));
  const promoPrice = computeDiscount(promo, originalPrice);
  return Math.min(promoPrice, currentPrice);
}

export class CouponTargetNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CouponTargetNotFoundError';
  }
}

// Resolves "what does this specific target cost right now" for every
// applicable type, so routes/promos.ts's /validate endpoint and every
// checkout route share one lookup instead of re-deriving it per caller.
// originalAmount is what a struck-through price would show (current price,
// including any active sale) — the promo discount itself is still computed
// against the item's TRUE original price inside computePromoPrice above.
export async function resolveTargetPrice(targetType: CouponTargetType, targetId: string): Promise<{ currentPrice: number; originalPrice: number }> {
  switch (targetType) {
    case 'COURSE': {
      const course = await prisma.course.findUnique({ where: { id: targetId } });
      if (!course) throw new CouponTargetNotFoundError('Course not found.');
      return { currentPrice: getCurrentPrice(course), originalPrice: course.originalPrice };
    }
    case 'LIVE_TRAINING': {
      const training = await prisma.liveTraining.findUnique({ where: { id: targetId } });
      if (!training || !training.price) throw new CouponTargetNotFoundError('Live training not found or is free.');
      return { currentPrice: getCurrentLiveTrainingPrice(training) ?? 0, originalPrice: training.price };
    }
    case 'DIGITAL_PRODUCT': {
      const product = await prisma.digitalProduct.findUnique({ where: { id: targetId } });
      if (!product) throw new CouponTargetNotFoundError('Product not found.');
      return { currentPrice: getCurrentProductPrice(product), originalPrice: product.price };
    }
    case 'AI_TOOL': {
      // Every 30-day AI tool purchase (config/aiToolSubscriptions.ts) plus the
      // per-item AI add-ons that have their own checkout.
      if (targetId.startsWith(`${COLORING_PROMO_TARGET_ID}:`)) {
        const pack = findColoringPack(targetId.slice(COLORING_PROMO_TARGET_ID.length + 1));
        if (!pack) throw new CouponTargetNotFoundError('Unknown coloring pack.');
        return { currentPrice: pack.priceTetri, originalPrice: pack.priceTetri };
      }
      const AI_TOOL_PRICES: Record<string, number> = {
        ...Object.fromEntries(AI_SUBSCRIPTION_TOOLS.map(key => [key, AI_TOOL_MONTHLY_PRICE_MINOR])),
        'english-tutor': TUTOR_SUBSCRIPTION_PRICE_GEL,
        'educator-hub': EDUCATOR_VIP_PRICE_GEL,
        'business-ai': BUSINESS_AI_PRICE_GEL,
        // A student's own AI Course Mentor pass, per tier (routes/payments/mentorPassCheckout.ts).
        ...Object.fromEntries(MENTOR_PASS_TIERS.map(tier => [MENTOR_PASS_PROMO_TARGET(tier), MENTOR_PASS_PRICE_MINOR[tier]])),
        // Children's book animated video add-on (bookAnimationPlan.ts).
        'book-animation': ANIMATION_PRICE_TETRI,
      };
      const price = AI_TOOL_PRICES[targetId];
      if (price == null) throw new CouponTargetNotFoundError('Unknown AI tool.');
      return { currentPrice: price, originalPrice: price };
    }
    case 'CHILDRENS_BOOK': {
      // Priced fresh from pageCount + audio add-on (tetri), never from the
      // stored priceGel/totalPriceGel columns — same rule as the book
      // checkout route itself.
      const book = await prisma.bookProject.findUnique({ where: { id: targetId }, select: { pageCount: true, audioAddOnPurchased: true, animationAddOnPurchased: true } });
      if (!book) throw new CouponTargetNotFoundError('Book not found.');
      const price = calculateTotalBookPrice(calculateBookPrice(book.pageCount), !!book.audioAddOnPurchased, !!book.animationAddOnPurchased);
      return { currentPrice: price, originalPrice: price };
    }
  }
}

// Shared by every checkout route (BOG + Stripe, course/live-training/
// product/AI-tool) — validates the code (if one was sent), re-derives the
// target's true original price server-side, and returns the actual amount
// to charge. Never trusts a client-supplied discountedAmount. Returns the
// unmodified baseChargeAmount and a null promo when no code was sent, so a
// caller never needs its own separate "no promo" branch.
// AUDIT NOTE (fixed): the usage claim used to be a separate step
// (recordPromoRedemption), called by each checkout route only once its own
// order/free-grant was created — a plain read-check here (findValidPromoCode)
// followed, several lines and sometimes a network call later, by an
// unconditional `currentUses: { increment: 1 }`. That's a check-then-act
// race: two concurrent checkouts arriving near maxUses could both pass the
// read check before either write landed, letting a capped/single-use code be
// redeemed more times than maxUses allows. Fixed by claiming the slot
// atomically right here, as part of applying the promo — every caller of
// this function is already at the "about to create an order" point (the
// separate /promos/validate preview endpoint calls findValidPromoCode
// directly, never this function, so a plain preview still never spends a
// use). `currentUses: { lt: promo.maxUses }` re-checks the cap as part of
// the same atomic write; only one concurrent claim near the limit can ever
// win, and the loser gets a clear, retriable error instead of silently
// succeeding uncounted.
export async function quotePromoToCheckout(
  rawPromoCode: string | null | undefined,
  targetType: CouponTargetType,
  targetId: string,
  baseChargeAmount: number
): Promise<{ chargeAmount: number; appliedPromo: PromoCode | null }> {
  if (!rawPromoCode) return { chargeAmount: baseChargeAmount, appliedPromo: null };
  // A matching pending payment already owns its use. The atomic claim below
  // still enforces maxUses for every genuinely new checkout.
  const promo = await findValidPromoCode(rawPromoCode, targetType, targetId, true);
  const { originalPrice } = await resolveTargetPrice(targetType, targetId);
  const chargeAmount = computePromoPrice(baseChargeAmount, originalPrice, promo);
  if (promo.isGiftCard) giftCardHolds.set(promo, Math.max(0, baseChargeAmount - chargeAmount));

  return { chargeAmount, appliedPromo: promo };
}

export async function claimPromoRedemption(promo: PromoCode, client: Prisma.TransactionClient = prisma): Promise<void> {
  const claim = await client.promoCode.updateMany({
    where: {
      id: promo.id, isActive: true,
      // If an admin changed the quoted discount, scope or cap, request a
      // fresh quote instead of claiming an outdated offer.
      discountPercent: promo.discountPercent, discountAmount: promo.discountAmount,
      applicableType: promo.applicableType, applicableTargetIds: { equals: promo.applicableTargetIds },
      maxUses: promo.maxUses,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      ...(promo.maxUses != null ? { currentUses: { lt: promo.maxUses } } : {}),
    },
    // Gift card: spend exactly the quoted part of the balance. The
    // discountAmount equality above makes this a compare-and-swap, so two
    // concurrent checkouts can never both spend the same balance.
    data: { currentUses: { increment: 1 }, ...(promo.isGiftCard ? { discountAmount: { decrement: giftCardAmountOf(promo) } } : {}) },
  });
  if (claim.count === 0) throw new PromoCodeError('This promo code is no longer available or has reached its usage limit.');
}

export async function applyPromoToCheckout(
  rawPromoCode: string | null | undefined, targetType: CouponTargetType, targetId: string, baseChargeAmount: number
): Promise<{ chargeAmount: number; appliedPromo: PromoCode | null }> {
  const quoted = await quotePromoToCheckout(rawPromoCode, targetType, targetId, baseChargeAmount);
  if (quoted.appliedPromo) await claimPromoRedemption(quoted.appliedPromo);
  return quoted;
}

// Gift card balances are only tracked (spent, and given back on a failed
// payment) on the BOG checkout path. Stripe checkout rejects them up-front.
export async function rejectGiftCardCode(rawPromoCode: string): Promise<void> {
  const promo = await prisma.promoCode.findUnique({ where: { code: rawPromoCode.trim().toUpperCase() }, select: { isGiftCard: true } });
  if (promo?.isGiftCard) throw new PromoCodeError('სასაჩუქრე ბარათით გადახდა მხოლოდ საქართველოს ბანკის ბარათით (ლარში) შეიძლება.');
}
