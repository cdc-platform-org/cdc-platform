// Run: node --test src/utils/__tests__/inAppBrowser.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { isFacebookInAppBrowser } from '../inAppBrowser.ts';

// Real-world User-Agent strings (shortened only where the tail is irrelevant).
const UA = {
  facebookIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.37.110;FBBV/612345678;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/ka_GE;FBOP/5]',
  facebookAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.6422.165 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/468.1.0.56.78;]',
  messengerIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/455.0.0.36.106;FBBV/598765432;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.4;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]',
  messengerAndroid:
    'Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230901.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 [FBAN/Orca-Android;FBAV/452.0.0.45.109;FBPN/com.facebook.orca;FBLC/ka_GE;FBBV/587654321;FBCR/MAGTI;FBMF/Google;FBBD/google;FBDV/Pixel 7;FBSV/13;FBCA/arm64-v8a:null;FBDM/{density=2.625,width=1080,height=2205};]',
  messengerLiteNoFban: 'Mozilla/5.0 (Linux; Android 12; wv) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 MessengerLite/350.0',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.6422.165 Mobile Safari/537.36',
  safariIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chromeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/125.0.6422.80 Mobile/15E148 Safari/604.1',
  desktopChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  instagramIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.40.92 (iPhone15,2; iOS 17_5; ka_GE; ka; scale=3.00; 1179x2556; 603208297)',
};

test('Facebook in-app browser is detected on iOS (FBAN/FBAV) and Android (FB_IAB/FBAV)', () => {
  assert.equal(isFacebookInAppBrowser(UA.facebookIos), true);
  assert.equal(isFacebookInAppBrowser(UA.facebookAndroid), true);
});

test('Messenger in-app browser is detected, with or without the FBAN token', () => {
  assert.equal(isFacebookInAppBrowser(UA.messengerIos), true);
  assert.equal(isFacebookInAppBrowser(UA.messengerAndroid), true);
  assert.equal(isFacebookInAppBrowser(UA.messengerLiteNoFban), true);
});

test('each token alone is enough', () => {
  assert.equal(isFacebookInAppBrowser('Mozilla/5.0 [FBAN/FBIOS]'), true);
  assert.equal(isFacebookInAppBrowser('Mozilla/5.0 [FBAV/470.0]'), true);
  assert.equal(isFacebookInAppBrowser('Mozilla/5.0 Messenger'), true);
});

test('regular browsers are not flagged', () => {
  for (const key of ['chromeAndroid', 'safariIos', 'chromeIos', 'desktopChrome'] as const) {
    assert.equal(isFacebookInAppBrowser(UA[key]), false, key);
  }
});

test('Instagram webview is out of scope (Facebook and Messenger only)', () => {
  assert.equal(isFacebookInAppBrowser(UA.instagramIos), false);
});

test('look-alike text without the exact tokens is not flagged', () => {
  // Tokens are case-sensitive and must be followed by "/" (FBAN/FBAV/FB_IAB)
  // or start a word (Messenger).
  assert.equal(isFacebookInAppBrowser('Mozilla/5.0 fban/1 fbav/2 messenger'), false);
  assert.equal(isFacebookInAppBrowser('Mozilla/5.0 XFBAV/1 MyFBAN/2'), false);
  assert.equal(isFacebookInAppBrowser('Mozilla/5.0 FBAN FBAV'), false);
});

test('missing or empty User-Agent is not flagged', () => {
  assert.equal(isFacebookInAppBrowser(undefined), false);
  assert.equal(isFacebookInAppBrowser(null), false);
  assert.equal(isFacebookInAppBrowser(''), false);
});
