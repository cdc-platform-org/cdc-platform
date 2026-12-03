// Browser-side Sentry init — auto-discovered and injected into the client
// webpack entry by @sentry/nextjs's own config wrapper (see next.config.mjs),
// the current recommended replacement for the deprecated sentry.client.config.ts
// convention. NEXT_PUBLIC_-prefixed so it's readable in the browser bundle;
// a Sentry DSN is not a secret (write-only, scoped to accepting events), same
// reasoning as any other NEXT_PUBLIC_ id in this app.
import * as Sentry from '@sentry/nextjs';

// NFC business cards: the page link /c/<token> and the API paths /nfc-cards/<token> contain a SECRET. Replace any card
// token (ia-xxxxxxxxxxxx) wherever it appears in an event (url, transaction name, breadcrumbs, spans, messages).
const NFC_TOKEN = /\bia-[a-hj-km-np-z2-9]{12}\b/gi; // exact shape of services/nfcCards/token.ts; the \b keeps words like "media-library" intact
function scrubNfcTokens<T>(event: T): T {
  return JSON.parse(JSON.stringify(event).replace(NFC_TOKEN, 'ia-[redacted]')) as T;
}

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.1,
    beforeSend: scrubNfcTokens,
    beforeSendTransaction: scrubNfcTokens,
  });
}

// Required by @sentry/nextjs for it to track Pages Router client-side
// navigations (page-to-page transitions) as part of error/performance
// context, instead of only the initial page load.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
