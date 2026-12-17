// Drives the storyboard in Chromium and captures frames over the DevTools screencast (much sharper than
// Playwright's built-in video). Each step lasts at least as long as its voice clip; start times are returned
// on the same clock as the frames so audio and subtitles line up exactly. Uses the Frontend's Playwright.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { prepareAuth } from './auth.mjs';
import { installOverlay, showRing } from './overlay.mjs';

// CSS viewport x device scale = output pixels, so the UI stays large and readable.
export const FORMATS = {
  '16:9': { width: 1920, height: 1080, viewport: { width: 1280, height: 720 }, scale: 1.5 },
  '9:16': { width: 1080, height: 1920, viewport: { width: 432, height: 768 }, scale: 2.5 },
};

const STEP_GAP = 0.45;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadChromium(repoRoot) {
  try {
    return createRequire(path.join(repoRoot, 'Frontend/package.json'))('@playwright/test').chromium;
  } catch {
    throw new Error('Playwright not found. Run `pnpm install` in Frontend/, then `pnpm exec playwright install chromium`.');
  }
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
}

async function bringIntoView(page, locator) {
  await locator.waitFor({ state: 'visible', timeout: 15_000 });
  const moved = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    // Keep targets clear of the header and the subtitle band at the bottom.
    if (r.top >= innerHeight * 0.1 && r.bottom <= innerHeight * 0.8) return false;
    const target = r.height > innerHeight * 0.7 ? r.top - 80 : r.top + r.height / 2 - innerHeight * 0.45;
    scrollBy({ top: target, behavior: 'smooth' });
    return true;
  });
  if (moved) await sleep(700);
  return locator.boundingBox();
}

async function glide(page, cursor, box) {
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const from = { ...cursor };
  const frames = 28;
  for (let i = 1; i <= frames; i += 1) {
    const t = i / frames;
    const ease = t * t * (3 - 2 * t);
    await page.mouse.move(from.x + (to.x - from.x) * ease, from.y + (to.y - from.y) * ease);
    await sleep(16);
  }
  Object.assign(cursor, to);
}

async function perform(page, action, cursor, { allowSideEffects, signIn }) {
  if (action.type === 'signIn') return signIn(page);
  if (action.type === 'navigate') {
    const here = new URL(page.url());
    const there = new URL(action.url, here);
    if (here.pathname + here.search !== there.pathname + there.search) { await page.goto(action.url); await settle(page); }
    return;
  }
  if (action.type === 'wait') return sleep(action.ms);
  const locator = page.locator(action.selector).first();
  const box = await bringIntoView(page, locator);
  await page.evaluate(showRing, box);
  await glide(page, cursor, box);
  // A sideEffect action (e.g. a download that may cost a credit after launch) is only pointed at on a real account.
  const skip = action.sideEffect && !allowSideEffects;
  if (action.type === 'click' && !skip) { await sleep(250); await page.mouse.down(); await sleep(90); await page.mouse.up(); }
  if (action.type === 'fill' && !skip) {
    await locator.click();
    await locator.fill('');
    await locator.pressSequentially(action.value, { delay: 45 });
  }
  await sleep(action.type === 'highlight' ? 1100 : 450);
  await page.evaluate(showRing, null);
}

export async function record({ repoRoot, baseUrl, storyboard, durations, format, framesDir, authMode, token, allowWrites, headed, log, demo, locale }) {
  const spec = FORMATS[format];
  const chromium = loadChromium(repoRoot);
  const browser = await chromium.launch({ headless: !headed, args: [`--force-device-scale-factor=${spec.scale}`, '--hide-scrollbars'] });
  try {
    const { apply, signIn } = await prepareAuth({ mode: authMode, browser, baseUrl, token, demo, locale });
    const context = await browser.newContext({
      baseURL: baseUrl, viewport: spec.viewport, deviceScaleFactor: spec.scale, locale: 'en-US', acceptDownloads: true,
    });
    await apply(context);
    // On a real account a recording only reads: no click can pay, delete or publish unless --allow-writes.
    if ((authMode === 'token' || authMode === 'login') && !allowWrites) {
      await context.route((url) => url.pathname.startsWith('/api/'), (route) => (
        ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort()
      ));
    }
    await context.addInitScript(installOverlay);
    const page = await context.newPage();
    const response = await page.goto(storyboard.route);
    if (!response?.ok()) throw new Error(`${baseUrl}${storyboard.route} answered HTTP ${response?.status()}. Is the Frontend running?`);
    await settle(page);
    // The app drops a rejected token silently; without this the video would be recorded as a visitor.
    if ((authMode === 'token' || authMode === 'login')
      && !(await page.evaluate(() => sessionStorage.getItem('cdc_access_token') ?? localStorage.getItem('cdc_access_token')))) {
      throw new Error('The site rejected the sign-in token (expired or revoked).');
    }

    // Fail before recording if the page is not the tool (login gate, "unavailable" screen, renamed field).
    const actions = storyboard.steps.flatMap((s) => s.actions);
    const leaves = actions.findIndex((a) => a.type === 'navigate' && a.url !== storyboard.route);
    const first = actions.slice(0, leaves < 0 ? actions.length : leaves).find((a) => a.selector);
    if (first) {
      await page.locator(first.selector).first().waitFor({ state: 'visible', timeout: 60_000 })
        .catch(() => { throw new Error(`"${first.selector}" never appeared on ${storyboard.route} (auth mode: ${authMode}). Sign-in needed or the UI changed.`); });
    }

    // A dev server started from the wrong folder serves the page without CSS, which would still "record fine".
    const styled = await page.evaluate(() => [...document.styleSheets].some((sheet) => {
      try { return [...sheet.cssRules].some((rule) => rule.selectorText?.includes('.flex')); } catch { return false; }
    }));
    if (!styled) log('WARNING: the page seems to have no utility CSS. Check the Frontend dev server before using this video.');

    const frames = [];
    let origin = null;
    const cdp = await context.newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      origin ??= metadata.timestamp;
      const file = `f${String(frames.length).padStart(5, '0')}.jpg`;
      writeFileSync(path.join(framesDir, file), Buffer.from(data, 'base64'));
      frames.push({ file, at: Math.max(0, metadata.timestamp - origin) });
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 95, maxWidth: spec.width, maxHeight: spec.height, everyNthFrame: 1 });

    const cursor = { x: spec.viewport.width * 0.6, y: spec.viewport.height * 0.6 };
    await page.mouse.move(cursor.x, cursor.y);
    for (let i = 0; i < 50 && origin === null; i += 1) await sleep(100);
    if (origin === null) throw new Error('The browser delivered no frames.');
    const now = () => Date.now() / 1000 - origin;

    const starts = [];
    for (const [i, step] of storyboard.steps.entries()) {
      const start = now();
      starts.push(start);
      log(`  step ${step.id}/${storyboard.steps.length}: ${step.narration}`);
      for (const action of step.actions) await perform(page, action, cursor, { allowSideEffects: authMode === 'demo', signIn });
      const remaining = start + durations[i] + STEP_GAP - now();
      if (remaining > 0) await sleep(remaining * 1000);
    }
    await sleep(600);
    const total = now();
    await cdp.send('Page.stopScreencast');
    await context.close();
    return { frames, starts, total, width: spec.width, height: spec.height };
  } finally {
    await browser.close();
  }
}
