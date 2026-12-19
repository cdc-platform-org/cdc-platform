/**
 * Zod schemas for the LEGO QR generator endpoints: spending a code (routes/payments/qrCodeCheckout.ts POST /qr-code/consume) and
 * the owner's CDC-corner-button switch (routes/qrUploads.ts PATCH /:publicId/branding). Rules: services/payments/qrCodeAccess.ts,
 * services/qrUploads/qrBranding.ts.
 */
import { z } from 'zod';
import { QR_CODE_KINDS } from '../services/payments/qrCodeAccess';

/** `kind` is optional: an older open page sends no body and is treated as a non-base code. */
export const qrConsumeSchema = z.object({ kind: z.enum(QR_CODE_KINDS).optional() }).strict();

export const qrBrandingSchema = z.object({ removed: z.boolean() }).strict();
