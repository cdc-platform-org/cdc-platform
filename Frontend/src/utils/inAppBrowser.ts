// Detects the Facebook / Messenger in-app browser from a User-Agent string.
//
// Why: Google blocks or degrades its sign-in inside embedded webviews, so
// users who open a cdc.org.ge link from Facebook or Messenger get a bare
// password prompt instead of the normal account picker. The hint that tells
// them to open the page in Chrome/Safari lives in
// components/auth/InAppBrowserHint.tsx; this file only answers "is this the
// FB/Messenger webview?" so it can be unit-tested without a browser.
//
// The tokens Meta's apps put in the UA (case matters, they are always
// written this way):
//   FBAN/…    app name, e.g. FBAN/FBIOS (Facebook iOS), FBAN/MessengerForiOS,
//             FBAN/Orca-Android (Messenger Android)
//   FBAV/…    app version, present in both Facebook and Messenger
//   FB_IAB/…  Android Facebook in-app browser marker (comes with FBAV)
//   Messenger Messenger builds that drop the FBAN token (MessengerLite etc.)
// Instagram's webview has its own UA ("Instagram 300.0…") and is
// deliberately not matched here: the request was Facebook and Messenger only.
const FB_IN_APP_UA = /\b(?:FBAN|FBAV|FB_IAB)\/|\bMessenger/;

export function isFacebookInAppBrowser(userAgent: string | null | undefined): boolean {
  if (!userAgent) return false;
  return FB_IN_APP_UA.test(userAgent);
}
