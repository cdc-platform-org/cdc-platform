// Drives the storyboard in Chromium and captures frames over the DevTools screencast (much sharper than
// Playwright's built-in video). Each step lasts at least as long as its voice clip; start times are returned
// on the same clock as the frames so audio and subtitles line up exactly. Uses the Frontend's Playwright.
// Cursor and scroll timing come from lib/motion.mjs; the drawn cursor, ripple and ring from lib/overlay.mjs.
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { prepareAuth } from './auth.mjs';
import { glideDurationMs, glidePath, scrollDurationMs, scrollTarget, typingPlan } from './motion.mjs';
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

/** Scrolls the window to `top` over `ms` with an ease-in-out curve, frame by frame, so the screencast sees every step. */
async function animateScroll(page, top, ms) {
  if (ms <= 0) return;
  await page.evaluate(({ top: to, ms: length }) => new Promise((done) => {
    const root = document.scrollingElement || document.documentElement;
    root.style.scrollBehavior = 'auto'; // a page-wide `scroll-behavior: smooth` would fight every frame
    const from = scrollY;
    const t0 = performance.now();
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
    const tick = (now) => {
      const t = Math.min(1, (now - t0) / length);
      scrollTo(0, from + (to - from) * ease(t));
      if (t < 1) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  }), { top, ms });
  await sleep(150); // let lazy content and sticky headers settle before measuring the target again
}

/** Slow scroll by `delta` pixels (kept inside the page); `ms` overrides the distance-based length. */
async function scrollPageBy(page, delta, ms) {
  const { current, max } = await page.evaluate(() => ({
    current: scrollY,
    max: (document.scrollingElement || document.documentElement).scrollHeight - innerHeight,
  }));
  const top = scrollTarget({ current, delta, max });
  await animateScroll(page, top, scrollDurationMs(top - current, ms));
}

/**
 * Brings the target into the calm middle band of the screen, clear of the header and the subtitle band.
 * `force` (the storyboard's scroll action) always moves it to ~35% from the top, even when already visible.
 */
async function bringIntoView(page, locator, { force = false, ms } = {}) {
  await locator.waitFor({ state: 'visible', timeout: 15_000 });
  const delta = await locator.evaluate((el, always) => {
    const r = el.getBoundingClientRect();
    if (!always && r.top >= innerHeight * 0.1 && r.bottom <= innerHeight * 0.8) return 0;
    if (always) return r.height > innerHeight * 0.6 ? r.top - 80 : r.top + r.height / 2 - innerHeight * 0.35;
    return r.height > innerHeight * 0.7 ? r.top - 80 : r.top + r.height / 2 - innerHeight * 0.45;
  }, force);
  if (Math.abs(delta) >= 1) await scrollPageBy(page, delta, ms);
  return locator.boundingBox();
}

/** Moves the mouse along a gently curved, eased path; timed by the clock, so slow CDP calls do not stretch it. */
async function glide(page, cursor, box) {
  const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const ms = glideDurationMs(cursor, to);
  const points = glidePath(cursor, to, Math.max(12, Math.round(ms / 16)));
  const t0 = Date.now();
  for (const [i, point] of points.entries()) {
    await page.mouse.move(point.x, point.y);
    const wait = t0 + ((i + 1) / points.length) * ms - Date.now();
    if (wait > 0) await sleep(wait);
  }
  Object.assign(cursor, to);
}

async function perform(page, action, cursor, { allowSideEffects, signIn, camera }) {
  if (action.type === 'signIn') return signIn(page);
  if (action.type === 'navigate') {
    const here = new URL(page.url());
    const there = new URL(action.url, here);
    if (here.pathname + here.search !== there.pathname + there.search) {
      // A full page load paints white first. The camera keeps the old page on screen until the new one is drawn,
      // so the video cuts cleanly from one page to the next.
      camera.paused = true;
      try { await page.goto(action.url); await settle(page); } finally { camera.paused = false; }
      // The new page's cursor appears on the first mouse move, which also delivers a fresh frame.
      await page.mouse.move(cursor.x + 1, cursor.y);
      await page.mouse.move(cursor.x, cursor.y);
      await sleep(120);
    }
    return;
  }
  if (action.type === 'wait') return sleep(action.ms);
  if (action.type === 'scroll') {
    if (action.selector) await bringIntoView(page, page.locator(action.selector).first(), { force: true, ms: action.ms });
    else await scrollPageBy(page, action.by, action.ms);
    return sleep(350);
  }
  const locator = page.locator(action.selector).first();
  const box = await bringIntoView(page, locator);
  await glide(page, cursor, box);
  // The ring lights up when the cursor arrives, so the eye goes cursor -> target, not the other way round.
  await page.evaluate(showRing, box);
  // A sideEffect action (e.g. a download that may cost a credit after launch) is only pointed at on a real account.
  const skip = action.sideEffect && !allowSideEffects;
  if (action.type === 'click' && !skip) { await sleep(350); await page.mouse.down(); await sleep(120); await page.mouse.up(); }
  if (action.type === 'fill' && !skip) {
    await locator.click();
    await locator.fill('');
    // Chunks through insertText (one input event each): readable typing that a slow re-render cannot stretch.
    const { chunks, delayMs } = typingPlan(action.value);
    for (const chunk of chunks) { await page.keyboard.insertText(chunk); await sleep(delayMs); }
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
      // A service worker's own requests would pass the routes below (the API stubs and the remote-demo guard).
      serviceWorkers: 'block',
    });
    await apply(context);
    // On a real account a recording only reads: no click can pay, delete or publish unless --allow-writes.
    if ((authMode === 'token' || authMode === 'login') && !allowWrites) {
      await context.route((url) => url.pathname.startsWith('/api/'), (route) => (
        ['GET', 'HEAD', 'OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort()
      ));
    }
    await context.addInitScript(installOverlay);
    // A dev server compiles a page on its first visit, which would be recorded as seconds of white screen.
    // Asking for every page of the tour once, before the camera runs, gets that out of the way (errors don't matter here).
    // Local only: these requests do not go through the page's routes, and a live site has nothing to compile.
    const pages = [...new Set([storyboard.route, ...storyboard.steps.flatMap((s) => s.actions).filter((a) => a.type === 'navigate').map((a) => a.url)])];
    if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(baseUrl.replace(/\/+$/, ''))) {
      for (const url of pages) await context.request.get(url, { timeout: 120_000 }).catch(() => {});
    }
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
    const camera = { paused: false };
    let origin = null;
    const cdp = await context.newCDPSession(page);
    cdp.on('Page.screencastFrame', ({ data, sessionId, metadata }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      if (camera.paused && origin !== null) return; // the last frame stays on screen (frameList holds it)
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
      for (const action of step.actions) await perform(page, action, cursor, { allowSideEffects: authMode === 'demo', signIn, camera });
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
