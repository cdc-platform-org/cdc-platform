// Removing the CDC corner button AFTER paying. A free owner clicks "Remove CDC corner button" under a photo QR (QrBrandingToggle.tsx),
// the server answers 402 and the plan dialog opens (QrPaywall reason 'branding'). The BOG checkout leaves the page, so that QR's id,
// which lives only in React state, would be lost: the paid plan would cover new uploads only, while the printed code kept the button.
// So right before the redirect the id is kept here in localStorage. Back on the tool, once the billing status shows a paying account,
// useBrandingAfterPlan (QrBrandingToggle.tsx) sends the removal once. The server checks ownership and the plan again, so a stored id
// unlocks nothing by itself. A pending id expires after 24 h (an abandoned payment). No imports: the node tests load this file
// (e2e/tools/qr-freemium-unit.spec.ts).

export const BRANDING_AFTER_PLAN_KEY = 'cdc.qr.removeBrandingAfterPlan';
export const BRANDING_AFTER_PLAN_TTL_MS = 24 * 60 * 60 * 1000;
/** Same 10-character public id as the photo page (services/qrViewerService.ts isQrViewerId; Backend qrTraffic.ts). */
const PUBLIC_ID = /^[A-Za-z0-9]{10}$/;

export type BrandingKeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Remembers the QR whose removal the plan dialog was opened for (ignored for a malformed id). */
export function rememberBrandingAfterPlan(store: BrandingKeyStore, publicId: string, now = Date.now()): void {
  if (PUBLIC_ID.test(publicId)) store.setItem(BRANDING_AFTER_PLAN_KEY, JSON.stringify({ publicId, at: now }));
}

/** The pending id, or null. An unreadable, malformed or expired entry is cleared. */
export function pendingBrandingAfterPlan(store: BrandingKeyStore, now = Date.now()): string | null {
  const raw = store.getItem(BRANDING_AFTER_PLAN_KEY);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { publicId?: unknown; at?: unknown };
    const age = typeof value.at === 'number' ? now - value.at : -1;
    if (typeof value.publicId === 'string' && PUBLIC_ID.test(value.publicId) && age >= 0 && age < BRANDING_AFTER_PLAN_TTL_MS) return value.publicId;
  } catch { /* not JSON: cleared below */ }
  store.removeItem(BRANDING_AFTER_PLAN_KEY);
  return null;
}

export function clearBrandingAfterPlan(store: BrandingKeyStore): void {
  store.removeItem(BRANDING_AFTER_PLAN_KEY);
}

/** window.localStorage, or null where it is blocked (private mode, disabled storage) or on the server. */
export function browserKeyStore(): BrandingKeyStore | null {
  try { return typeof window === 'undefined' ? null : window.localStorage; } catch { return null; }
}
