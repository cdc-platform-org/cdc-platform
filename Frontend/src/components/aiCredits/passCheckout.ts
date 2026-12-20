// What the "Buy" button of TopupModal (BuyPassButton.tsx) does with the answer of POST /payments/checkout/ai-tool/:key
// (Backend routes/payments/aiToolCheckout.ts): go to the BOG payment page, or tell the user the tool is already
// included (admin / course / admin grant - the server never charges them). Pure, so it is unit-tested without a browser.

export interface PassCheckoutAnswer {
  paymentId?: string;
  redirectUrl: string | null;
  included?: boolean;
  enrolled?: boolean;
}

export type PassCheckoutStep = { kind: 'redirect'; url: string } | { kind: 'included' } | { kind: 'error' };

export function passCheckoutStep(answer: PassCheckoutAnswer | null | undefined): PassCheckoutStep {
  const url = answer?.redirectUrl;
  if (url) {
    // Only an https payment page leaves the site (BOG is https-only), never http:, javascript: or another scheme.
    try {
      if (new URL(url).protocol === 'https:') return { kind: 'redirect', url };
    } catch {
      // not a URL at all
    }
    return { kind: 'error' };
  }
  // No payment page: the server says access is live already (included, or a code covered the whole price).
  if (answer?.included || answer?.enrolled) return { kind: 'included' };
  return { kind: 'error' };
}

/**
 * A refused checkout: 'notAvailable' when the tool is not on sale (403 TOOL_NOT_AVAILABLE from toolCatalogStatus.ts,
 * e.g. the admin set it to coming soon), where "try again" would never help; anything else is a plain 'error'.
 */
export function passCheckoutError(err: unknown): 'notAvailable' | 'error' {
  const code = (err as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return code === 'TOOL_NOT_AVAILABLE' ? 'notAvailable' : 'error';
}
