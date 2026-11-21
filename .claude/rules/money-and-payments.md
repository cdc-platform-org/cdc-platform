---
paths:
  - "Backend/src/services/payments/**"
  - "Backend/src/routes/payments/**"
  - "Backend/src/routes/{stripePayments,billing,invoices,wallet,orders,giftCards,promos}.ts"
  - "Backend/src/routes/admin/{adminPayouts,adminFinance}.ts"
  - "Backend/src/services/**/*{Pricing,pricing,Sale,Checkout,checkout,Fulfillment,Escrow,Payout,Billing,Invoice,Coupon,GiftCard,Wallet}*.ts"
  - "Frontend/pages/payments/**"
---

# Money and payments — loaded because you are touching payment or pricing code

- **Int minor units everywhere** (tetri/cents): DB columns, services, API payloads, Frontend state.
  Never `Float`, never an amount taken from the client — recompute it server-side with the pricing
  services (`productPricing.getCurrentProductPrice`, `coursePricing`, `liveTrainingPricing`).
- **Fulfillment only from verified gateway state** — BOG callback/status check
  (`routes/payments/bogCallback.ts`), Stripe signed webhook, or reconciliation — through the shared
  completion functions (`learningPaymentFulfillment`, `productSaleService.completeProductPurchase`).
  It must be **idempotent**: a repeated callback changes nothing.
- **Atomic claims**: seats and promo usage are claimed together with the payment row (row locks in
  `learningCheckoutService`); reuse a matching pending checkout instead of opening a second one.
- **Commission math** (20 %) is integer arithmetic with explicit rounding; test an odd amount
  (e.g. 333 tetri) so the creator share + platform share always equal the charge.
- Discount rules: 2 GEL floor (`MIN_SALE_PRICE_MINOR`), product max 80 %, course max 90 %
  (`validateProductDiscount`, `validateCourseDiscount`) — keep client and server copies in sync.
- **Tests**: every change here gets a jest test that fails without it; mock the gateway, never call
  real BOG/Stripe. Production smoke tests never submit a payment.
- Before calling it done: run the `critic-correctness` and `critic-security` subagents on the diff
  (REVIEW.md invariants 1–3) and `/verify`.
