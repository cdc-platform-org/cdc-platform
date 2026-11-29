// Must be imported before any other module in server.ts (Sentry's own
// README: "Sentry should be initialized as early in your app as possible...
// otherwise auto-instrumentation of these modules will not work") — that's
// why this is its own file imported as literally server.ts's first line,
// ahead of even 'express-async-errors', rather than folded into server.ts.
import dotenv from 'dotenv';
dotenv.config();

import * as Sentry from '@sentry/node';

// NFC business cards: the page link /c/<token> and the API paths /nfc-cards/<token> contain a SECRET. Replace any card
// token (ia-xxxxxxxxxxxx) wherever it appears in an event (url, transaction name, breadcrumbs, spans, messages).
const NFC_TOKEN = /\bia-[a-hj-km-np-z2-9]{12}\b/gi; // exact shape of services/nfcCards/token.ts; the \b keeps words like "media-library" intact
function scrubNfcTokens<T>(event: T): T {
  return JSON.parse(JSON.stringify(event).replace(NFC_TOKEN, 'ia-[redacted]')) as T;
}

// Deliberately NOT requireEnv() — same "optional until configured" pattern
// as every other integration in utils/env.ts (Bunny, Gemini, ...). The app
// must still boot without a Sentry account configured.
const dsn = process.env.SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
    beforeSend: scrubNfcTokens,
    beforeSendTransaction: scrubNfcTokens,
  });
}
