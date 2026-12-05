// End-to-end smoke test of the BUILT extension (dist/) in real Chromium:
//  1. Excel test double (fixture-excel.html, served on an Office host via request routing):
//     lesson start from the side panel -> background frame routing -> hand/spotlight/card ->
//     click advance -> formula-bar advance -> practice check with a common mistake -> pass.
//  2. The live excel.cloud.microsoft landing page (signed out): Lesson 0 finds "Sign in".
//  3. Side panel screenshots (catalog, lesson, mock chat).
// Usage: pnpm build && PW_FROM=<folder with playwright installed> node e2e/smoke.mjs [outDir]
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = resolve(here, '..', 'dist');
const out = resolve(process.argv[2] || resolve(here, 'out'));
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(resolve(process.env.PW_FROM || process.cwd(), 'package.json'))('playwright');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 760 },
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${dist}`, `--load-extension=${dist}`],
});
let [sw] = ctx.serviceWorkers();
if (!sw) sw = await ctx.waitForEvent('serviceworker');
const extId = sw.url().split('/')[2];
check('extension loaded', !!extId, extId);

const fixture = readFileSync(resolve(here, 'fixture-excel.html'), 'utf8');
await ctx.route('https://excel.cloud.microsoft/__tutor-fixture*', (r) => r.fulfill({ contentType: 'text/html', body: fixture }));

// Side panel opened as a normal tab (same page the browser shows in the side panel).
async function panel(width = 400) {
  const p = await ctx.newPage();
  await p.setViewportSize({ width, height: 820 });
  await p.goto(`chrome-extension://${extId}/sidepanel/index.html`);
  return p;
}
async function startLesson(sp, lessonId, urlPart, lang) {
  return sp.evaluate(
    async ({ lessonId, urlPart, lang }) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((t) => (t.url || '').includes(urlPart));
      return chrome.runtime.sendMessage({ type: 'startLesson', lessonId, lang, tabId: tab.id });
    },
    { lessonId, urlPart, lang },
  );
}
const root = (page) => page.locator('#cdc-office-tutor-root');

// ---------- 1. Excel test double ----------
const xl = await ctx.newPage();
await xl.goto('https://excel.cloud.microsoft/__tutor-fixture');
await sleep(2500); // frame hello + ribbon detection
check('corner help button mounted', (await root(xl).locator('.fab').count()) === 1);

const sp = await panel();
const started = await startLesson(sp, 'excel-01-autosum', '__tutor-fixture', 'ka');
check('side panel -> background -> page: lesson started', started?.ok === true, JSON.stringify(started));
await xl.bringToFront();

// Step 1 (type data, manual): enter the data like a learner would.
for (const [c, v] of [['A1', '10'], ['A2', '20'], ['A3', '30']]) await xl.fill(`input[data-cell=${c}]`, v);
await root(xl).locator('.card .btn.primary').click(); // Next
// Step 2 (Name Box, manual)
await sleep(600);
const spotOn = await root(xl).locator('.spot.on').count();
check('spotlight on Name Box', spotOn === 1);
await xl.click('input[data-cell=A4]');
await root(xl).locator('.card .btn.primary').click();
// Step 3: Home tab (click advance). Wrong click first -> gentle hint.
await sleep(900);
await xl.click('input[data-cell=D6]');
await sleep(200);
check('wrong click shows a hint, does not block', (await root(xl).locator('.card .hint').count()) === 1);
await xl.click('input[data-cell=A4]');
await sleep(300);
await xl.click('[role=tab]:has-text("Home")');
await sleep(1200);
const text4 = await root(xl).locator('.card .text').textContent();
check('advanced to AutoSum step on target click', /AutoSum/.test(text4 || ''), text4);
const hand = await root(xl).locator('.hand').evaluate((el) => el.style.transform);
const btnBox = await xl.locator('[data-unique-id=AutoSum]').boundingBox();
const [hx, hy] = (hand.match(/-?\d+/g) || []).map(Number);
check('hand points at AutoSum', hx > btnBox.x && hx < btnBox.x + btnBox.width && hy > btnBox.y && hy < btnBox.y + btnBox.height, `hand ${hx},${hy}`);
check('shortcut chip shown', (await root(xl).locator('.chip.key').textContent())?.includes('Alt+='));
await sleep(700);
await xl.screenshot({ path: resolve(out, '1-excel-hand-autosum.png') });
await xl.click('[data-unique-id=AutoSum]');
await sleep(1500);
// Step 5 waits for the formula bar: AutoSum already wrote =SUM(A1:A3) -> lesson completes -> practice.
const practiceShown = await root(xl).locator('.card .eyebrow').textContent().catch(() => '');
check('formula bar advance -> practice card', /პრაქტიკა|Practice/.test(practiceShown || ''), practiceShown);

// Practice: wrong range first (common mistake), then right.
await xl.evaluate(() => window.__setCell('B4', '=SUM(B1:B4)'));
await root(xl).locator('.card .btn.primary').click();
const mistake = await root(xl).locator('.card .hint').last().textContent();
check('common mistake explained (circular range)', /B1:B3/.test(mistake || ''), mistake);
await root(xl).locator('.card .btn', { hasText: 'დახმარება' }).click();
check('help level 1 shows a hint', (await root(xl).locator('.card .hint').count()) >= 2);
await xl.screenshot({ path: resolve(out, '2-excel-practice-mistake.png') });
await xl.evaluate(() => window.__setCell('B4', '=SUM(B1:B3)'));
await root(xl).locator('.card .btn.primary').click();
await sleep(300);
const passed = await root(xl).locator('.card .hint.ok').count();
check('practice passes and is stored', passed === 1);
const progress = await sp.evaluate(async () => (await chrome.storage.local.get('progress')).progress);
check('progress saved', progress?.['excel-01-autosum']?.practicePassed === true && progress['excel-01-autosum'].stepsDone === true);

// Corner chat (mock): question -> answer with "Show me" -> plays steps.
await root(xl).locator('.card .btn.icon').last().click(); // close practice card
await root(xl).locator('.fab').click();
await root(xl).locator('.chat input').fill('როგორ გავამუქო ტექსტი?');
await root(xl).locator('.chat input').press('Enter');
await sleep(800);
const bot = await root(xl).locator('.chat .msg.bot').last().textContent();
check('corner chat answers (mock)', /მუქი/.test(bot || ''), bot?.slice(0, 80));
await xl.screenshot({ path: resolve(out, '3-excel-corner-chat.png') });
await root(xl).locator('.chat .msg.bot .btn').last().click();
await sleep(1500);
check('"Show me" plays steps with the hand', (await root(xl).locator('.hand.on').count()) === 1);
await xl.close();

// ---------- 2. Live landing page, Lesson 0 ----------
const live = await ctx.newPage();
try {
  await live.goto('https://excel.cloud.microsoft/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await sleep(6000);
  const r = await startLesson(sp, 'start-00-where-to-start', 'excel.cloud.microsoft/', 'ka');
  check('live page: lesson 0 started', r?.ok === true, JSON.stringify(r));
  await live.bringToFront();
  await root(live).locator('.card .btn.primary').click();
  await sleep(2500);
  const notFound = await root(live).locator('.card.center').count();
  const spot = await root(live).locator('.spot.on').count();
  check('live page: "Sign in" found and highlighted', spot === 1 && notFound === 0);
  await live.screenshot({ path: resolve(out, '4-live-excel-lesson0-signin.png') });
  await root(live).locator('.card .btn[aria-label="გამოტოვება"]').click(); // skip "Sign in"
  await sleep(300);
  await root(live).locator('.card .btn.primary').click(); // account-creation explanation -> next
  await sleep(2500);
  const spot2 = await root(live).locator('.spot.on').count();
  check('live page: "Create blank workbook" found', spot2 === 1);
  await live.screenshot({ path: resolve(out, '5-live-excel-lesson0-blank.png') });
} catch (e) {
  check('live page reachable', false, String(e).slice(0, 120));
}

// ---------- 3. Side panel screenshots ----------
await sp.bringToFront();
await sp.reload();
await sleep(600);
await sp.screenshot({ path: resolve(out, '6-panel-catalog.png') });
await sp.locator('.lesson', { hasText: 'AutoSum' }).click();
await sleep(300);
await sp.screenshot({ path: resolve(out, '7-panel-lesson.png') });
await sp.locator('.tabs button').nth(1).click();
await sp.locator('.ask input').fill('რას ნიშნავს #DIV/0!?');
await sp.locator('.ask input').press('Enter');
await sleep(800);
await sp.screenshot({ path: resolve(out, '8-panel-chat.png') });
await sp.locator('.seg button', { hasText: 'EN' }).click();
await sp.locator('.tabs button').nth(0).click();
await sleep(300);
check('language switch to en', /Lessons/.test((await sp.locator('.tabs').textContent()) || ''));

// ---------- 4. CDC sign-in hand-over + server answer (both faked here; no real network) ----------
const PROD = 'https://cdc-api-prod-ffd3e9cma2a4a3f9.westeurope-01.azurewebsites.net';
const TOKEN = `ot_${'A'.repeat(43)}`;
const connectPage = (apiBaseUrl) => `<!doctype html><title>connect</title><body><script>
  addEventListener('message', (e) => { if (e.data && e.data.type === 'cdc-office-tutor-connected') document.title = 'connected'; });
  setTimeout(() => postMessage({ type: 'cdc-office-tutor-token', token: '${TOKEN}', apiBaseUrl: '${apiBaseUrl}' }, location.origin), 800);
</script></body>`;
await ctx.route('https://www.cdc.org.ge/office-tutor/connect?evil*', (r) => r.fulfill({ contentType: 'text/html', body: connectPage('https://evil.example/api') }));
await ctx.route('https://www.cdc.org.ge/office-tutor/connect?ok*', (r) => r.fulfill({ contentType: 'text/html', body: connectPage(`${PROD}/api`) }));
let rated = null;
await ctx.route(`${PROD}/api/office-tutor/chat`, (r) =>
  r.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { answer: 'Use "AutoSum".', sources: [{ title: 'Excel: SUM', url: 'https://learn.microsoft.com/office/vba/api/excel.worksheetfunction.sum' }], lessonId: 'excel-01-autosum', logId: '0b0e6a52-2f3c-4a7e-9a55-6d1c1f9c2b11', usage: { used: 1, limit: 20 } } }) }),
);
await ctx.route(`${PROD}/api/office-tutor/rate`, (r) => {
  rated = r.request().postDataJSON();
  return r.fulfill({ contentType: 'application/json', body: '{"data":{"ok":true}}' });
});
const settingsNow = async () => (await sp.evaluate(() => chrome.storage.local.get('settings'))).settings ?? {};

const evil = await ctx.newPage();
await evil.goto('https://www.cdc.org.ge/office-tutor/connect?evil=1');
await sleep(2000);
check('connect: foreign API address refused', (await evil.title()) !== 'connected' && !(await settingsNow()).apiToken);
await evil.close();

const good = await ctx.newPage();
await good.goto('https://www.cdc.org.ge/office-tutor/connect?ok=1');
await sleep(2000);
const st = await settingsNow();
check('connect: token stored, page told', (await good.title()) === 'connected' && st.apiToken === TOKEN && st.apiBaseUrl === PROD, st.apiBaseUrl);
await good.close();

await sp.bringToFront();
await sp.locator('.tabs button').nth(1).click();
await sp.locator('.ask input').fill('how do I add up a column?');
await sp.locator('.ask input').press('Enter');
await sleep(1500);
const srcCount = await sp.locator('.msg.bot .sources a').count();
check('server answer shows sources + lesson + rating', srcCount === 1 && (await sp.locator('.msg.bot .rate button').count()) === 2, `sources ${srcCount}`);
await sp.screenshot({ path: resolve(out, '9-panel-chat-server.png') });
await sp.locator('.msg.bot .rate button').last().click();
await sleep(800);
check('thumbs down sent to /rate', rated?.rating === -1 && rated?.logId?.length === 36, JSON.stringify(rated));
await sp.locator('.tabs button').nth(2).click();
await sleep(300);
check('settings shows signed in', (await sp.locator('.note.ok').count()) === 1);
await sp.screenshot({ path: resolve(out, '10-panel-settings-signed-in.png') });

await ctx.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed; screenshots in ${out}`);
process.exit(failed.length ? 1 : 0);
