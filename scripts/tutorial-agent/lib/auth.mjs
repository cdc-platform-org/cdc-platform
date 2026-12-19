// How the recording browser gets signed in. All of it happens in a throwaway browser context.
//   demo  (default on localhost): a made-up user, every /api call stubbed - needs only the Frontend, touches no data.
//         On a live https site only with remoteDemo (--remote-demo, the recorder job of workers/tutorial-recorder): the same stubs,
//         plus guardRemoteDemo below, so the recording reads public pages and nothing else leaves the browser.
//   token: --auth-cookie / TUTORIAL_AUTH_TOKEN = a real access token.
//   login: TUTORIAL_LOGIN_EMAIL + TUTORIAL_LOGIN_PASSWORD through the real form (before recording starts).
//   none : record as a visitor.

import { demoResponder } from './demoApi.mjs';

const DEMO_USER = {
  id: 'tutorial-demo-user', email: 'demo@example.test', fullName: 'Demo User', name: 'Demo User',
  role: 'Student', adminRole: null, status: 'APPROVED', termsAccepted: true, termsAcceptedAt: '2026-01-01T00:00:00Z',
};

export const isLocal = (baseUrl) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test)$/.test(new URL(baseUrl).hostname);

export function pickAuthMode({ requested = 'auto', token, baseUrl, remoteDemo = false }) {
  if (requested !== 'auto') {
    // Checked here so a typo or missing secret stops the run before any speech is billed.
    if (!['demo', 'token', 'login', 'none'].includes(requested)) throw new Error(`Unknown --auth "${requested}" (auto, demo, token, login, none).`);
    if (requested === 'token' && !token) throw new Error('Token auth needs --auth-cookie <token> or TUTORIAL_AUTH_TOKEN.');
    if (requested === 'login' && !(process.env.TUTORIAL_LOGIN_EMAIL && process.env.TUTORIAL_LOGIN_PASSWORD)) throw new Error('Login auth needs TUTORIAL_LOGIN_EMAIL and TUTORIAL_LOGIN_PASSWORD.');
    // Demo mode fakes the session and the API; it is for a local build, not for a live site.
    if (requested === 'demo' && !isLocal(baseUrl)) {
      if (!remoteDemo) throw new Error('--auth demo works only against a local --base-url (or a live https site with --remote-demo).');
      if (new URL(baseUrl).protocol !== 'https:') throw new Error('--remote-demo needs an https:// --base-url.');
    }
    return requested;
  }
  if (token) return 'token';
  if (process.env.TUTORIAL_LOGIN_EMAIL && process.env.TUTORIAL_LOGIN_PASSWORD) return 'login';
  return isLocal(baseUrl) ? 'demo' : 'none';
}

function seedStorage(context, baseUrl, { token, user, extra = {}, extraSession = {} }) {
  return context.addInitScript(({ origin, token: t, user: u, extra: x, extraSession: xs }) => {
    // Init scripts run on every site the page visits; the session belongs to the target site only.
    if (location.origin !== origin) return;
    // Hide the consent overlays in this throwaway browser: essential cookies only, nothing sent anywhere.
    localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() }));
    for (const [key, value] of Object.entries(x)) localStorage.setItem(key, value);
    for (const [key, value] of Object.entries(xs)) sessionStorage.setItem(key, value);
    if (t) localStorage.setItem('cdc_access_token', t);
    if (u) {
      localStorage.setItem('cdc_user', JSON.stringify(u));
      localStorage.setItem('cdc_terms_accepted', u.id);
    }
  }, { origin: new URL(baseUrl).origin, token, user, extra, extraSession });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Third-party trackers a page may load: a recording must not count as a visit or a conversion.
const TRACKER_HOSTS = /(^|\.)(google-analytics\.com|googletagmanager\.com|doubleclick\.net|facebook\.com|facebook\.net|clarity\.ms|hotjar\.com|hotjar\.io|tiktok\.com|linkedin\.com|licdn\.com)$/i;

/** What remote demo lets through besides the stubbed /api: reads only (GET/HEAD), and nothing to a tracker. */
export function remoteDemoVerdict(method, url) {
  const { hostname } = new URL(url);
  if (TRACKER_HOSTS.test(hostname)) return 'abort';
  return ['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) ? 'continue' : 'abort';
}

/**
 * Remote demo on a live site: every /api call is already answered inside the browser (stubApi, never sent on); this blocks the rest that
 * could change or count anything: any non-GET request (forms, beacons, same-origin analytics such as /_vercel/insights) and trackers.
 */
export async function guardRemoteDemo(context) {
  await context.route((url) => !url.pathname.startsWith('/api/'), (route) => (
    remoteDemoVerdict(route.request().method(), route.request().url()) === 'continue' ? route.continue() : route.abort()
  ));
  // WebSockets bypass context.route: none is opened to the live site from a demo session.
  if (typeof context.routeWebSocket === 'function') await context.routeWebSocket(/.*/, (ws) => ws.close());
}

async function stubApi(context, answer) {
  await context.route((url) => url.pathname.startsWith('/api/'), async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    // The tool's canned answers (demo.api) first; a delay lets the page show its own "thinking..." state on camera.
    const canned = request.method() === 'OPTIONS' ? null : answer(request.method(), pathname);
    if (canned) {
      if (canned.delayMs) await sleep(canned.delayMs);
      return route.fulfill({ status: canned.status, contentType: 'application/json', headers, body: JSON.stringify(canned.body) });
    }
    let body = { data: [] };
    if (pathname.endsWith('/auth/me')) body = { user: DEMO_USER };
    else if (pathname.endsWith('/qr-code/status')) body = { isAdmin: false, freeCodes: { limit: 5, used: 1, remaining: 4 }, plan: { active: false, planKey: null, expiresAt: null }, daily: { limit: 50, used: 0, remaining: 50 }, promo: { active: Date.now() < Date.parse('2027-04-01T00:00:00+04:00'), endsAt: '2027-03-31T20:00:00.000Z' } }; // qrBillingService.ts QrBillingStatus (promo: Backend services/payments/qrPromo.ts)
    else if (pathname.includes('/site-content/')) body = { data: null };
    return route.fulfill({ status: 200, contentType: 'application/json', headers, body: JSON.stringify(body) });
  });
}

async function loginAndGetState(browser, baseUrl) {
  const context = await browser.newContext({ baseURL: baseUrl });
  await seedStorage(context, baseUrl, {});
  const page = await context.newPage();
  try {
    await page.goto('/en/auth/login');
    await page.locator('#email').fill(process.env.TUTORIAL_LOGIN_EMAIL);
    await page.locator('#password').fill(process.env.TUTORIAL_LOGIN_PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL((url) => !url.pathname.includes('/auth/login'), { timeout: 20_000 });
  } catch {
    // Playwright's own message can echo what was typed, so it is not passed on.
    throw new Error('Sign-in failed. Check TUTORIAL_LOGIN_EMAIL / TUTORIAL_LOGIN_PASSWORD and --base-url.');
  }
  const session = await page.evaluate(() => {
    const read = (k) => sessionStorage.getItem(k) ?? localStorage.getItem(k);
    return { token: read('cdc_access_token'), user: JSON.parse(read('cdc_user') ?? 'null') };
  });
  await context.close();
  return session;
}

/**
 * Prepares the recording context for the chosen mode. Returns { apply(context), signIn(page) }:
 * signIn is the storyboard's "signIn" action - in a demo that starts signed out (tool.demo.signedOut) it stores the made-up user, so the
 * next page load is signed in; in every other case the browser already holds its session and it does nothing.
 */
export async function prepareAuth({ mode, browser, baseUrl, token, demo = { signedOut: false, localStorage: {}, sessionStorage: {}, api: [] }, locale = 'en' }) {
  let session = {};
  if (mode === 'demo') session = { token: 'tutorial-demo-token', user: DEMO_USER };
  else if (mode === 'token') session = { token: token.replace(/^token=/, '') };
  else if (mode === 'login') {
    session = await loginAndGetState(browser, baseUrl);
    if (!session.token) throw new Error('Signed in, but no session token was stored.');
  }
  const startsSignedOut = mode === 'demo' && demo.signedOut;

  const apply = async (context) => {
    await seedStorage(context, baseUrl, { ...(startsSignedOut ? {} : session), extra: demo.localStorage, extraSession: demo.sessionStorage });
    if (session.token && !startsSignedOut) await context.addCookies([{ name: 'token', value: session.token, url: baseUrl }]);
    if (mode === 'demo' && !isLocal(baseUrl)) await guardRemoteDemo(context);
    if (mode === 'demo') await stubApi(context, demoResponder(demo.api, locale));
  };
  const signIn = async (page) => {
    if (!startsSignedOut) return;
    await page.evaluate(({ t, u }) => {
      localStorage.setItem('cdc_access_token', t);
      localStorage.setItem('cdc_user', JSON.stringify(u));
      localStorage.setItem('cdc_terms_accepted', u.id);
    }, { t: session.token, u: session.user });
    await page.context().addCookies([{ name: 'token', value: session.token, url: baseUrl }]);
  };
  return { apply, signIn };
}
