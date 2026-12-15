// How the recording browser gets signed in. All of it happens in a throwaway browser context.
//   demo  (default on localhost): a made-up user, every /api call stubbed - needs only the Frontend, touches no data.
//   token: --auth-cookie / TUTORIAL_AUTH_TOKEN = a real access token.
//   login: TUTORIAL_LOGIN_EMAIL + TUTORIAL_LOGIN_PASSWORD through the real form (before recording starts).
//   none : record as a visitor.

const DEMO_USER = {
  id: 'tutorial-demo-user', email: 'demo@example.test', fullName: 'Demo User', name: 'Demo User',
  role: 'Student', adminRole: null, status: 'APPROVED', termsAccepted: true, termsAcceptedAt: '2026-01-01T00:00:00Z',
};

export const isLocal = (baseUrl) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost|.+\.test)$/.test(new URL(baseUrl).hostname);

export function pickAuthMode({ requested = 'auto', token, baseUrl }) {
  if (requested !== 'auto') {
    // Checked here so a typo or missing secret stops the run before any speech is billed.
    if (!['demo', 'token', 'login', 'none'].includes(requested)) throw new Error(`Unknown --auth "${requested}" (auto, demo, token, login, none).`);
    if (requested === 'token' && !token) throw new Error('Token auth needs --auth-cookie <token> or TUTORIAL_AUTH_TOKEN.');
    if (requested === 'login' && !(process.env.TUTORIAL_LOGIN_EMAIL && process.env.TUTORIAL_LOGIN_PASSWORD)) throw new Error('Login auth needs TUTORIAL_LOGIN_EMAIL and TUTORIAL_LOGIN_PASSWORD.');
    // Demo mode fakes the session and the API; it is for a local build, not for a live site.
    if (requested === 'demo' && !isLocal(baseUrl)) throw new Error('--auth demo works only against a local --base-url.');
    return requested;
  }
  if (token) return 'token';
  if (process.env.TUTORIAL_LOGIN_EMAIL && process.env.TUTORIAL_LOGIN_PASSWORD) return 'login';
  return isLocal(baseUrl) ? 'demo' : 'none';
}

function seedStorage(context, baseUrl, { token, user }) {
  return context.addInitScript(({ origin, token: t, user: u }) => {
    // Init scripts run on every site the page visits; the session belongs to the target site only.
    if (location.origin !== origin) return;
    // Hide the consent overlays in this throwaway browser: essential cookies only, nothing sent anywhere.
    localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() }));
    if (t) localStorage.setItem('cdc_access_token', t);
    if (u) {
      localStorage.setItem('cdc_user', JSON.stringify(u));
      localStorage.setItem('cdc_terms_accepted', u.id);
    }
  }, { origin: new URL(baseUrl).origin, token, user });
}

async function stubApi(context) {
  await context.route((url) => url.pathname.startsWith('/api/'), (route) => {
    const { pathname } = new URL(route.request().url());
    let body = { data: [] };
    if (pathname.endsWith('/auth/me')) body = { user: DEMO_USER };
    else if (pathname.endsWith('/qr-code/status')) body = { isAdmin: false, freeCodes: { limit: 5, used: 1, remaining: 4 }, plan: { active: false, planKey: null, expiresAt: null }, daily: { limit: 50, used: 0, remaining: 50 } }; // qrBillingService.ts QrBillingStatus
    else if (pathname.includes('/site-content/')) body = { data: null };
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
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

/** Returns a function that prepares the recording context for the chosen mode. */
export async function prepareAuth({ mode, browser, baseUrl, token }) {
  let session = {};
  if (mode === 'demo') session = { token: 'tutorial-demo-token', user: DEMO_USER };
  else if (mode === 'token') session = { token: token.replace(/^token=/, '') };
  else if (mode === 'login') {
    session = await loginAndGetState(browser, baseUrl);
    if (!session.token) throw new Error('Signed in, but no session token was stored.');
  }

  return async (context) => {
    await seedStorage(context, baseUrl, session);
    if (session.token) await context.addCookies([{ name: 'token', value: session.token, url: baseUrl }]);
    if (mode === 'demo') await stubApi(context);
  };
}
