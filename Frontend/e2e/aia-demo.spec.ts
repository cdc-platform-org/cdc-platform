import { test, expect, Page } from '@playwright/test';

// UI test of the Aia stage demo (/dashboard/aia-demo): voice orb, subtitles, the three
// stage buttons and the live "Lego course builder", with the whole API mocked at the
// network layer (no seeded user, no AI key, no Azure account). It checks what the
// browser owns: the orb states, the canvas filling from the JSON, the module mini
// chat, the quiet usage icon, voice/limit fallbacks and the 40/60 layout. Server-side
// rules (validation, links, plan math, limits) are covered by Backend jest.

// Chromium's fake microphone (a steady tone) lets the real recording pipeline run: MediaRecorder -> decode ->
// 16 kHz WAV -> /live-avatar/stt. The denied-microphone test overrides getUserMedia itself, so the flags are harmless there.
test.use({ permissions: ['microphone'], launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

const TOKEN_KEY = 'cdc_access_token';
const USER_KEY = 'cdc_user';
const ADMIN = { id: 'e2e-admin', name: 'E2E Admin', email: 'e2e-admin@cdc.test', role: 'Student', status: 'APPROVED', adminRole: 'MANAGER', termsAcceptedAt: '2026-01-01T00:00:00.000Z' };
const STUDENT = { ...ADMIN, id: 'e2e-student', adminRole: null };

const USAGE = {
  day: '2026-11-28',
  usage: { llmPromptTokens: 2000, llmCompletionTokens: 400, ttsChars: 1200, sttSeconds: 7, videoSeconds: 0, practiceRounds: 3 },
  costUsd: { llm: 0.0005, speech: 0.0192, video: 0, total: 0.0197 },
  limits: { videoSeconds: 600, ttsChars: 20000, practiceRounds: 40, maxCostUsd: 1.5 },
  remaining: { videoSeconds: 600, ttsChars: 18800, practiceRounds: 37, costUsd: 1.48 },
};

const WHO_SAY = 'გამარჯობათ, მე ვარ აია, CDC-ის ლეგო-არქიტექტორი.';
const DESIGN_GUEST = 'მე უკვე ვიცი Adobe Photoshop და მინდა ვისწავლო გრაფიკული დიზაინი AI-ით.';
const DESIGN_SAY = 'მშვენიერია, Photoshop-ის ცოდნას ვცნობ და ამ მოდულებს გამოვტოვებ.';

const EMPTY = { diagnosticMode: null, diagnostic: [], profile: null, modules: [], showFinale: false, plan: null };
const mod = (i: number, title: string, minutes: number, startDay: number, endDay: number, extra: Record<string, unknown> = {}) => ({
  id: `m${i}`, title, minutes, resource: { kind: i % 2 ? 'video' : 'text', title: `რესურსი ${i}` }, toolKey: null, practice: `დავალება ${i}`, startDay, endDay, installUrl: null, ...extra,
});
const DESIGN_CANVAS = {
  diagnosticMode: 'light',
  diagnostic: [
    { topic: 'Adobe Photoshop', status: 'confirmed', note: 'ცოდნა დადასტურებულია' },
    { topic: 'ფენები და ნიღბები', status: 'confirmed', note: '' },
    { topic: 'სურათის გენერაცია AI-ით', status: 'gap', note: 'ჯერ არ შემოწმებულა' },
    { topic: 'პრომპტინგი', status: 'partial', note: '' },
  ],
  profile: { goal: 'გრაფიკული დიზაინი AI-ით', adjacentTool: 'Figma AI ფუნქციებით', daysPerWeek: 3, minutesPerSession: 40 },
  modules: [
    mod(1, 'AI ხელსაწყოები გრაფიკოსისთვის', 40, 1, 1),
    mod(2, 'პრომპტინგი გამოსახულებისთვის', 40, 3, 3),
    mod(3, 'Figma: AI ფუნქციები', 40, 5, 5, { toolKey: 'figma', installUrl: 'https://www.figma.com/downloads/' }),
    mod(4, 'AI და Photoshop ერთ პროცესში', 40, 8, 8),
    mod(5, 'პრაქტიკული პროექტი', 80, 10, 12),
  ],
  showFinale: true,
  plan: { totalMinutes: 240, sessions: 6, calendarDays: 12, package: 'payg14' },
};

// A tiny in-memory stand-in for the plan API (Backend routes/aiaPlans.ts): it saves what the page sends, derives the
// module statuses and the progress percentage like the server does, and answers 404 / 409 where the server would.
// The real rules (IDOR, validation, idempotency, schedule math) are covered by Backend jest on a real Postgres.
interface SavedModule { id: string; title: string; done: boolean }
interface SavedPlan {
  id: string;
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED';
  language: string;
  canvas: { modules: Record<string, unknown>[] } & Record<string, unknown>;
  modules: SavedModule[];
  lines: { role: string; text: string }[];
  moduleLines: Record<string, { role: string; text: string }[]>;
}
let savedSeq = 0;
function newSaved(canvas: SavedPlan['canvas'], language: string, lines: SavedPlan['lines'], doneCount = 0): SavedPlan {
  const modules = canvas.modules.map((m, i) => ({ id: `saved-${++savedSeq}`, title: String(m.title), done: i < doneCount }));
  return { id: `plan-${++savedSeq}`, status: 'ACTIVE', language, canvas, modules, lines, moduleLines: {} };
}
function planView(p: SavedPlan) {
  const done = p.modules.filter((m) => m.done).length;
  let firstOpen = true;
  const modules = p.canvas.modules.map((m, i) => {
    const status = p.modules[i].done ? 'COMPLETED' : firstOpen ? 'IN_PROGRESS' : 'LOCKED';
    if (!p.modules[i].done) firstOpen = false;
    return { ...m, id: p.modules[i].id, status };
  });
  if (p.status !== 'PAUSED') p.status = p.modules.length > 0 && done === p.modules.length ? 'COMPLETED' : 'ACTIVE';
  const progressPercent = p.modules.length ? Math.round((done / p.modules.length) * 100) : 0;
  return { plan: { id: p.id, status: p.status, teachingLanguage: p.language, progressPercent, pausedAt: null, completedAt: null }, canvas: { ...p.canvas, modules }, messages: p.lines };
}
const SAVED_LINES = [{ role: 'guest', text: DESIGN_GUEST }, { role: 'aia', text: DESIGN_SAY }];

interface PlanCall { method: string; path: string; body: Record<string, any> | undefined }

interface Calls {
  turns: Record<string, unknown>[];
  speech: Record<string, unknown>[];
  moduleAsks: Record<string, unknown>[];
  /** Every call to /aia-plan/*, in order. */
  plan: PlanCall[];
  /** The plan the (mock) server holds right now. */
  saved: () => SavedPlan | null;
  /** Another window replaced the open plan with a new one (`done` modules ticked). */
  swap: (done?: number) => void;
  /** GET /aia-plan/current works again. */
  heal: () => void;
  /** Each speech-to-text upload: its content type and the first bytes of the body. */
  stt: { contentType: string; head: string; bytes: number; lang: string | null }[];
}

interface Opts {
  user?: typeof ADMIN | typeof STUDENT;
  /** Milliseconds /turn takes, so the "thinking" state is observable. */
  turnDelayMs?: number;
  speechLimit?: boolean;
  /** /turn answers 429 with this limit code (e.g. ROUNDS_LIMIT). */
  turnLimitCode?: string;
  /** The speech endpoint answers 500 this many times, then works. */
  speechFailures?: number;
  /** The config says Azure Speech is not set up: the demo must run in text. */
  speechUnavailable?: boolean;
  fallback?: boolean;
  /** The server already holds a saved plan (the design course, `done` modules ticked) when the page loads. */
  savedPlan?: { language?: string; done?: number };
  /** Every write to /aia-plan answers 500 (reads still work). */
  planFailure?: boolean;
  /** GET /aia-plan/current answers 500 (the page cannot restore) until calls.heal() is called. */
  restoreFails?: boolean;
  /** POST /aia-plan takes this long, so the first save is still in flight when the student clicks something. */
  planCreateDelayMs?: number;
}

/** ~1.5 s of a quiet tone as raw 16 kHz / 16-bit PCM, like /live-avatar/speech returns. */
function pcm(): Buffer {
  const samples = 24000;
  const out = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.round(Math.sin(i / 12) * 4000), i * 2);
  return out;
}

async function mockApi(page: Page, opts: Opts = {}): Promise<Calls> {
  let store: SavedPlan | null = null;
  if (opts.savedPlan) {
    store = newSaved(DESIGN_CANVAS as unknown as SavedPlan['canvas'], opts.savedPlan.language ?? 'ka', [...SAVED_LINES], opts.savedPlan.done ?? 0);
    store.moduleLines[store.modules[1].id] = [{ role: 'guest', text: 'ძველი კითხვა' }, { role: 'aia', text: 'ძველი პასუხი' }];
  }
  let restoreBroken = Boolean(opts.restoreFails);
  const calls: Calls = {
    turns: [],
    speech: [],
    moduleAsks: [],
    plan: [],
    saved: () => store,
    // Another window archives the open plan and starts a new one (the design course with `done` modules ticked).
    swap: (done = 0) => {
      store = newSaved(DESIGN_CANVAS as unknown as SavedPlan['canvas'], store?.language ?? 'ka', [...SAVED_LINES], done);
    },
    heal: () => {
      restoreBroken = false;
    },
    stt: [],
  };
  const user = opts.user ?? ADMIN;
  await page.addInitScript(([tokenKey, userKey, u]) => {
    window.localStorage.setItem(tokenKey as string, 'e2e-token');
    window.localStorage.setItem(userKey as string, JSON.stringify(u));
    window.localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() }));
  }, [TOKEN_KEY, USER_KEY, user]);

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^.*\/api/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/auth/me') return json(200, { user });
    if (path === '/aia-demo/config') return json(200, { data: { aiAvailable: true, speechAvailable: !opts.speechUnavailable, usage: USAGE } });
    if (path === '/aia-demo/turn') {
      const body = request.postDataJSON() as Record<string, unknown>;
      calls.turns.push(body);
      if (opts.turnDelayMs) await new Promise((r) => setTimeout(r, opts.turnDelayMs));
      if (opts.turnLimitCode) return json(429, { message: 'limit', code: opts.turnLimitCode, suggest: 'text' });
      const language = String(body.language ?? 'ka');
      const base = { guestLine: null, scripted: false, fallback: false, language };
      // Georgian keeps the fixed scripts; another language is written by the model (the mock marks it with the language code).
      if (body.scene === 'who') return json(200, { data: { ...base, say: language === 'ka' ? WHO_SAY : `[${language}] ${WHO_SAY}`, canvas: body.canvas ?? EMPTY, scripted: language === 'ka' }, usage: USAGE });
      if (body.scene === 'free') return json(200, { data: { ...base, say: 'კარგი, გისმენთ.', canvas: body.canvas ?? EMPTY, scripted: language === 'ka' }, usage: USAGE });
      if (body.scene === 'design') return json(200, { data: { ...base, say: DESIGN_SAY, guestLine: DESIGN_GUEST, canvas: DESIGN_CANVAS, fallback: Boolean(opts.fallback), language: opts.fallback ? 'ka' : language }, usage: USAGE });
      return json(200, { data: { ...base, say: `პასუხი: ${String(body.message)}`, canvas: DESIGN_CANVAS }, usage: USAGE });
    }
    if (path === '/aia-demo/module-ask') {
      const body = request.postDataJSON() as Record<string, unknown>;
      calls.moduleAsks.push(body);
      const answer = 'დაიწყეთ ბანერის ზომიდან.';
      if (typeof body.moduleId === 'string' && store) (store.moduleLines[body.moduleId] ??= []).push({ role: 'guest', text: String(body.question) }, { role: 'aia', text: answer });
      return json(200, { data: { answer }, usage: USAGE });
    }
    if (path.startsWith('/aia-plan')) {
      const method = request.method();
      const body = request.postData() ? (request.postDataJSON() as Record<string, any>) : undefined;
      calls.plan.push({ method, path, body });
      if (opts.planFailure && method !== 'GET') return json(500, { message: 'plan failed' });
      if (method === 'GET' && path === '/aia-plan/current') {
        if (restoreBroken) return json(500, { message: 'restore failed' });
        return json(200, { data: store ? planView(store) : null });
      }
      if (method === 'POST' && path === '/aia-plan') {
        if (opts.planCreateDelayMs) await new Promise((r) => setTimeout(r, opts.planCreateDelayMs));
        // like the server: saving never replaces an open plan on its own
        if (store) return json(409, { message: 'A saved plan already exists; archive it first.', code: 'PLAN_EXISTS' });
        store = newSaved(body!.canvas, body!.language, body!.lines ?? []);
        return json(201, { data: planView(store) });
      }
      if (path === '/aia-plan/archive') {
        // with an id only that plan is archived; without one, whatever is open
        if (store && (!body?.planId || body.planId === store.id)) {
          store = null;
          return json(200, { data: { archived: 1 } });
        }
        return json(200, { data: { archived: 0 } });
      }
      if (!store) return json(404, { message: 'No such plan or module.', code: 'NOT_FOUND' });
      // every other write names the plan the page shows; a plan that is not the open one is a 404
      if (body && 'planId' in body && body.planId !== store.id) return json(404, { message: 'No such plan or module.', code: 'NOT_FOUND' });
      if (method === 'PUT' && path === '/aia-plan/current') {
        const kept = new Map(store.modules.map((m) => [m.title.toLowerCase(), m]));
        store.canvas = body!.canvas;
        store.modules = store.canvas.modules.map((m) => kept.get(String(m.title).toLowerCase()) ?? { id: `saved-${++savedSeq}`, title: String(m.title), done: false });
        return json(200, { data: planView(store) });
      }
      const mark = path.match(/^\/aia-plan\/modules\/([^/]+)$/);
      if (method === 'PATCH' && mark) {
        const target = store.modules.find((m) => m.id === mark[1]);
        if (!target) return json(404, { message: 'No such plan or module.', code: 'NOT_FOUND' });
        if (store.status === 'PAUSED') return json(409, { message: 'The plan is paused.', code: 'PLAN_PAUSED' });
        target.done = Boolean(body!.completed);
        return json(200, { data: planView(store) });
      }
      if (path === '/aia-plan/pause' || path === '/aia-plan/resume') {
        store.status = path.endsWith('pause') ? 'PAUSED' : 'ACTIVE';
        return json(200, { data: planView(store) });
      }
      if (path === '/aia-plan/messages') {
        store.lines.push(...body!.lines);
        return json(200, { data: { saved: body!.lines.length } });
      }
      const history = path.match(/^\/aia-plan\/modules\/([^/]+)\/messages$/);
      if (history) return json(200, { data: store.moduleLines[history[1]] ?? [] });
    }
    if (path === '/live-avatar/stt') {
      const body = request.postDataBuffer() ?? Buffer.alloc(0);
      calls.stt.push({ contentType: request.headers()['content-type'] ?? '', head: body.subarray(0, 4).toString('ascii'), bytes: body.length, lang: new URL(request.url()).searchParams.get('lang') });
      return json(200, { data: { text: 'მინდა გრაფიკული დიზაინი' } });
    }
    if (path === '/live-avatar/speech') {
      calls.speech.push(request.postDataJSON() as Record<string, unknown>);
      if (opts.speechFailures && calls.speech.length <= opts.speechFailures) return json(500, { message: 'speech failed' });
      if (opts.speechLimit) return json(429, { message: 'Daily voice limit reached.', code: 'TTS_LIMIT', suggest: 'text' });
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: pcm() });
    }
    return json(404, { message: `unmocked ${path}` });
  });
  return calls;
}

const orb = (page: Page) => page.getByTestId('voice-orb');
// The page clips sideways overflow (scrollWidth looks fine), so also check that no element of the stage pokes out of the viewport.
const noHorizontalScroll = (page: Page) =>
  page.evaluate(() => {
    const vw = window.innerWidth;
    const stage = document.querySelector('[data-testid="aia-demo-stage"]');
    const pokesOut = Array.from(stage?.querySelectorAll('*') ?? []).some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > vw + 1 || r.left < -1);
    });
    return document.documentElement.scrollWidth <= vw + 1 && !pokesOut;
  });

test.describe('Aia stage demo', () => {
  test('shows the orb, the three stage buttons and an empty canvas, with cost hidden behind an icon', async ({ page }) => {
    await mockApi(page);
    await page.goto('/dashboard/aia-demo');

    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('orb-status')).toHaveText('მზადაა');
    await expect(page.getByTestId('scene-who')).toContainText('ვინ არის აია? (CDC არქიტექტურა)');
    await expect(page.getByTestId('scene-design')).toContainText('დემო: გრაფიკული დიზაინი (Photoshop ვიცი)');
    await expect(page.getByTestId('scene-free')).toContainText('თავისუფალი დიალოგი / ჟიურის კითხვა');
    for (const id of ['canvas-diagnostic', 'canvas-profile', 'canvas-modules', 'canvas-finale']) await expect(page.getByTestId(id)).toHaveAttribute('data-filled', 'false');
    // The empty diagnostic explains the two entry paths the student can choose from.
    await expect(page.getByTestId('canvas-diagnostic')).toContainText('მსუბუქ, მარტივ ტესტს და მიზნის დასახელებას სწრაფი სტარტისთვის');
    await expect(page.getByTestId('canvas-diagnostic')).toContainText('დეტალურ ტესტირებას (რეკომენდებულია)');

    // No admin bar, no daily-cost counters on the stage; usage opens only from the small icon.
    await expect(page.getByText('ადმინისტრატორის რეჟიმი')).toHaveCount(0);
    await expect(page.getByTestId('usage-popover')).toHaveCount(0);
    await expect(page.getByText(/\$\d|USD|ლიმიტ/)).toHaveCount(0);
    await page.getByTestId('usage-info-button').click();
    await expect(page.getByTestId('usage-popover')).toContainText('3 / 40');
    await expect(page.getByTestId('usage-popover')).toContainText('$0.020 / $1.50');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('usage-popover')).toHaveCount(0);
  });

  test('"Who is Aia?" speaks the scripted line through the orb states and leaves the canvas empty', async ({ page }) => {
    const calls = await mockApi(page, { turnDelayMs: 400 });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-who').click();

    await expect(orb(page)).toHaveAttribute('data-state', 'thinking');
    await expect(page.getByTestId('orb-status')).toHaveText('აანალიზებს');
    await expect(orb(page)).toHaveAttribute('data-state', 'speaking');
    await expect(page.getByTestId('orb-status')).toHaveText('საუბრობს');
    await expect(page.getByTestId('subtitle-aia')).toHaveText(WHO_SAY);
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });

    expect(calls.turns[0]).toMatchObject({ scene: 'who' });
    expect(calls.speech[0]).toMatchObject({ text: WHO_SAY, lang: 'ka' });
    await expect(page.getByTestId('canvas-diagnostic')).toHaveAttribute('data-filled', 'false');
  });

  test('the design scene fills all four canvas blocks from the JSON', async ({ page }) => {
    await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();

    await expect(page.getByTestId('subtitle-guest')).toContainText(DESIGN_GUEST);
    await expect(page.getByTestId('subtitle-aia')).toHaveText(DESIGN_SAY);

    const diagnostic = page.getByTestId('canvas-diagnostic');
    await expect(diagnostic.getByTestId('diagnostic-mode')).toHaveAttribute('data-mode', 'light'); // the chosen path is labelled
    await expect(diagnostic.getByTestId('diagnostic-mode')).toHaveText('მსუბუქი ტესტი + მიზანი');
    await expect(diagnostic.locator('li')).toHaveCount(4);
    const photoshop = diagnostic.locator('li[data-status="confirmed"]').first();
    await expect(photoshop).toContainText('Adobe Photoshop');
    await expect(photoshop).toContainText('დადასტურებულია');
    await expect(photoshop).toContainText('დრო დაიზოგა');
    await expect(diagnostic.locator('li[data-status="gap"]')).toContainText('შესამოწმებელია');

    await expect(page.getByTestId('profile-goal')).toContainText('გრაფიკული დიზაინი AI-ით');
    await expect(page.getByTestId('plan-days')).toHaveText('12');
    await expect(page.getByTestId('plan')).toContainText('4 სთ');
    await expect(page.getByTestId('plan-package')).toHaveAttribute('data-package', 'payg14');
    await expect(page.getByTestId('plan-package')).toHaveText('Pay-as-you-go · 14 დღე');

    const cards = page.getByTestId('module-card');
    await expect(cards).toHaveCount(5);
    await expect(cards.nth(0).getByTestId('module-days')).toHaveText('დღე 1');
    await expect(cards.nth(4).getByTestId('module-days')).toHaveText('დღე 10–12');
    await expect(cards.nth(0).getByTestId('module-install')).toHaveCount(0);
    const install = cards.nth(2).getByTestId('module-install');
    await expect(install).toHaveAttribute('href', 'https://www.figma.com/downloads/');
    await expect(install).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(install).toHaveAttribute('target', '_blank');

    await expect(page.getByTestId('canvas-finale')).toContainText('პროქტორინგიანი გამოცდა');
    await expect(page.getByTestId('canvas-finale')).toContainText('QR სერტიფიკატი');
    await expect(page.getByTestId('canvas-finale')).toContainText('ციფრული პასპორტი');
    // Packages are named, never priced.
    await expect(page.getByText(/₾|\bGEL\b/)).toHaveCount(0);
  });

  test('a chosen detailed test is labelled as the recommended path', async ({ page }) => {
    await mockApi(page);
    await page.route('**/api/aia-demo/turn', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { say: 'დეტალურ ტესტს ვიწყებთ.', guestLine: null, scripted: false, fallback: false, language: 'ka', canvas: { ...EMPTY, diagnosticMode: 'thorough', diagnostic: [{ topic: 'ფენები', status: 'partial', note: '' }] } }, usage: USAGE }) }));
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('chat-input').fill('მინდა დეტალური ტესტი');
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('diagnostic-mode')).toHaveAttribute('data-mode', 'thorough');
    await expect(page.getByTestId('diagnostic-mode')).toHaveText('დეტალური ტესტირება · რეკომენდებულია');
  });

  test('"Ask Aia" on a module is a small chat about just that module', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();
    const card = page.getByTestId('module-card').nth(1);
    await expect(page.getByTestId('module-card').nth(0).getByTestId('module-ask-toggle')).toBeVisible(); // the first card starts open
    await expect(card.getByTestId('module-ask-toggle')).toBeHidden(); // the others are collapsed
    await card.getByTestId('module-toggle').click();
    await card.getByTestId('module-ask-toggle').click();
    await card.getByLabel('კითხვა ამ მოდულზე…').fill('საიდან დავიწყო?');
    await card.getByRole('button', { name: 'გაგზავნა' }).click();

    await expect(card.getByTestId('module-chat')).toContainText('საიდან დავიწყო?');
    await expect(card.getByTestId('module-chat')).toContainText('დაიწყეთ ბანერის ზომიდან.');
    expect(calls.moduleAsks[0]).toMatchObject({ moduleTitle: 'პრომპტინგი გამოსახულებისთვის', goal: 'გრაფიკული დიზაინი AI-ით', question: 'საიდან დავიწყო?' });
  });

  test('free dialogue: a typed message goes with the history and the current canvas', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    await page.getByTestId('scene-free').click();
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    await expect(page.getByTestId('chat-input')).toBeFocused(); // the cursor is waiting in the text field

    await page.getByTestId('chat-input').fill('რამდენ ხანში დავასრულებ?');
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('subtitle-aia')).toHaveText('პასუხი: რამდენ ხანში დავასრულებ?');

    const last = calls.turns[calls.turns.length - 1] as { message: string; history: { role: string; text: string }[]; canvas: { modules: unknown[] } };
    expect(last.message).toBe('რამდენ ხანში დავასრულებ?');
    expect(last.history.map((h) => h.role)).toEqual(['guest', 'aia', 'aia']);
    expect(last.canvas.modules).toHaveLength(5);
  });

  test('a daily voice limit never ends the demo: subtitles continue in text', async ({ page }) => {
    const calls = await mockApi(page, { speechLimit: true });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-who').click();

    await expect(page.getByTestId('subtitle-aia')).toHaveText(WHO_SAY);
    await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'limit');
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    // Now in text-only mode: the next turn does not ask for audio again.
    const speechCalls = calls.speech.length;
    await page.getByTestId('chat-input').fill('გამარჯობა');
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('subtitle-aia')).toHaveText('პასუხი: გამარჯობა');
    expect(calls.speech.length).toBe(speechCalls);
    // The text-only turn must not leave the orb stuck in "thinking" with every control disabled.
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('chat-input')).toBeEnabled();
    await expect(page.getByTestId('scene-free')).toBeEnabled();
  });

  test('without Azure Speech the very first scene runs in text and the demo stays usable', async ({ page }) => {
    const calls = await mockApi(page, { speechUnavailable: true });
    await page.goto('/dashboard/aia-demo');
    await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'voiceOff');
    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('module-card')).toHaveCount(5);
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    await page.getByTestId('chat-input').fill('გაგრძელება');
    await page.getByTestId('send-button').click();
    await expect(page.getByTestId('subtitle-aia')).toHaveText('პასუხი: გაგრძელება');
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    expect(calls.speech).toHaveLength(0);
  });

  test('an answers limit (not the voice limit) shows its own notice and leaves the page usable', async ({ page }) => {
    await mockApi(page, { turnLimitCode: 'ROUNDS_LIMIT' });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'turnLimit');
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('scene-design')).toBeEnabled();
  });

  test('a one-off voice failure skips that clip; the next answer asks for the voice again', async ({ page }) => {
    const calls = await mockApi(page, { speechFailures: 1 });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-who').click();
    await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'voiceOff'); // the first clip failed ...
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    await page.getByTestId('scene-free').click();
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    expect(calls.speech.length).toBeGreaterThanOrEqual(2); // ... and the next answer asked for the voice again
  });

  test('another teaching language with the prepared Georgian fallback speaks it with the Georgian voice; a change of language during a turn drops the late answer', async ({ page }) => {
    const calls = await mockApi(page, { fallback: true, turnDelayMs: 900 });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('lang-trigger').click();
    await page.getByTestId('lang-option-de').click();
    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('subtitle-aia')).toHaveText(DESIGN_SAY, { timeout: 8_000 });
    await expect(page.getByTestId('subtitles').locator('[lang="ka"]')).toHaveCount(1); // the fallback text is marked Georgian
    await expect.poll(() => calls.speech.length).toBeGreaterThan(0);
    expect(calls.speech[0]).toMatchObject({ lang: 'ka' });

    await expect(page.getByTestId('voice-orb')).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    await expect(page.getByTestId('plan-progress')).toBeVisible(); // the course is saved as a plan now
    await page.getByTestId('scene-who').click(); // a slow turn in German ...
    await expect(page.getByTestId('voice-orb')).toHaveAttribute('data-state', 'thinking');
    await page.getByTestId('lang-trigger').click();
    await page.getByTestId('lang-option-en').click(); // ... then the language changes (after the confirmation): a new demo
    await page.getByTestId('confirm-yes').click();
    await page.waitForTimeout(1500);
    await expect(page.getByTestId('subtitles')).toContainText('აირჩიეთ სცენა'); // the late German answer never shows
    await expect(page.getByTestId('voice-orb')).toHaveAttribute('data-state', 'ready');
  });

  test('the voice switch in the top bar mutes Aia without stopping the conversation', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('sound-toggle').click();
    await expect(page.getByTestId('sound-toggle')).toHaveAttribute('aria-pressed', 'false');
    await page.getByTestId('scene-who').click();
    await expect(page.getByTestId('subtitle-aia')).toHaveText(WHO_SAY);
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    expect(calls.speech).toHaveLength(0);
    await page.getByTestId('sound-toggle').click();
    await page.getByTestId('scene-free').click();
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    expect(calls.speech).toHaveLength(1);
  });

  test('a denied microphone shows a calm notice and keeps the text field usable', async ({ page }) => {
    await mockApi(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) }, configurable: true });
    });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('mic-button').click();
    await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'micDenied');
    await expect(orb(page)).toHaveAttribute('data-state', 'ready');
    await expect(page.getByTestId('chat-input')).toBeEnabled();
  });

  test('tells the presenter, quietly, when the prepared scenario was used instead of the model', async ({ page }) => {
    await mockApi(page, { fallback: true });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('canvas-modules')).toHaveAttribute('data-filled', 'true');
    await expect(page.getByTestId('fallback-note')).toHaveCount(0);
    await page.getByTestId('usage-info-button').click();
    await expect(page.getByTestId('fallback-note')).toBeVisible();
  });

  test('the new demo button clears the subtitles and the canvas', async ({ page }) => {
    await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('module-card')).toHaveCount(5);
    await expect(page.getByTestId('plan-progress')).toBeVisible(); // saved: replacing it needs a confirmation
    await page.getByTestId('reset-demo').click();
    await page.getByTestId('confirm-yes').click();
    await expect(page.getByTestId('module-card')).toHaveCount(0);
    await expect(page.getByTestId('canvas-diagnostic')).toHaveAttribute('data-filled', 'false');
    await expect(page.getByTestId('subtitles')).toContainText('აირჩიეთ სცენა');
  });

  test('English labels on /en, and a non-admin only sees the admin-only note', async ({ page }) => {
    await mockApi(page);
    await page.goto('/en/dashboard/aia-demo');
    await expect(page.getByTestId('scene-design')).toContainText('Demo: graphic design (I know Photoshop)');
    await expect(page.getByTestId('orb-status')).toHaveText('Ready');
    await expect(page.getByTestId('canvas-modules')).toContainText('Modules snap together like Lego');
  });

  test('the teaching language: nine choices, sent with every request and used for the voice; changing it starts a new demo', async ({ page }) => {
    const calls = await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await expect(page.getByTestId('aia-demo-stage')).toHaveAttribute('data-language', 'ka');
    await page.getByTestId('lang-trigger').click();
    await expect(page.getByTestId('lang-list').getByRole('option')).toHaveCount(9);
    for (const [code, native] of [['ka', 'ქართული'], ['hy', 'Հայերեն'], ['uk', 'Українська'], ['az', 'Azərbaycanca']]) await expect(page.getByTestId(`lang-option-${code}`)).toContainText(native);

    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('module-card')).toHaveCount(5);
    await expect(page.getByTestId('plan-progress')).toBeVisible();
    await page.getByTestId('lang-trigger').click(); // (the click on the scene button closed the list)
    await page.getByTestId('lang-option-de').click();
    await page.getByTestId('confirm-yes').click(); // a saved plan: the new language replaces it only after the "yes"
    await expect(page.getByTestId('aia-demo-stage')).toHaveAttribute('data-language', 'de');
    await expect(page.getByTestId('module-card')).toHaveCount(0); // a new language starts a new demo
    await expect(page.getByTestId('subtitles')).toContainText('აირჩიეთ სცენა');

    await page.getByTestId('scene-who').click();
    await expect(page.getByTestId('subtitle-aia')).toContainText('[de]');
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    expect(calls.turns[calls.turns.length - 1]).toMatchObject({ scene: 'who', language: 'de' });
    expect(calls.speech[calls.speech.length - 1]).toMatchObject({ lang: 'de' });
    expect(calls.turns[0]).toMatchObject({ language: 'ka' });
  });

  test('only the automatic e-mails stay an illustrative next-stage preview; the progress block is real and carries no preview badge', async ({ page }) => {
    await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await expect(page.getByTestId('plan-blocks')).toHaveCount(0); // nothing before there is a plan
    await page.getByTestId('scene-design').click();

    const mail = page.getByTestId('preview-mail');
    await expect(page.getByTestId('preview-mail-badge')).toContainText('შემდეგი ეტაპი');
    await expect(mail).toContainText('წერილები ჯერ არ იგზავნება');
    await expect(mail.locator('li[data-mail]')).toHaveCount(6);
    await expect(mail.locator('li[data-mail="reminder"]')).toContainText('დღე 1'); // the first study day of the plan
    await expect(mail.locator('li[data-mail="expiry"]')).toContainText('დღე 9'); // three days before day 12
    expect((await mail.textContent()) ?? '').not.toMatch(/@|https?:\/\//); // no addresses
    await expect(mail.getByRole('button')).toHaveCount(0); // the preview is not a real feature

    // The progress block is the saved plan's real progress: no "next stage" badge, no illustrative note.
    const progress = page.getByTestId('plan-progress');
    await expect(progress).toBeVisible();
    await expect(page.getByTestId('plan-progress-badge')).toHaveCount(0);
    await expect(progress).not.toContainText('შემდეგი ეტაპი');
    await expect(page.getByTestId('preview-progress')).toHaveCount(0);
    await expect(progress.locator('[data-study="true"]')).toHaveCount(3); // 3 study days in week one
    await expect(page.getByTestId('progress-modules')).toHaveText('0 / 5');

    await page.goto('/en/dashboard/aia-demo'); // the saved plan comes back, now in English
    await expect(page.getByTestId('preview-mail-badge')).toHaveText('Next stage · preview');
    await expect(page.getByTestId('progress-modules')).toHaveText('0 of 5');
    await expect(page.getByTestId('plan-progress-badge')).toHaveCount(0);
  });

  test.describe('saved personal plan (progress, restore, pause, confirm)', () => {
    test('the first complete plan is saved with the conversation, and its modules become tickable', async ({ page }) => {
      const calls = await mockApi(page);
      await page.goto('/dashboard/aia-demo');
      await expect(page.getByTestId('module-check')).toHaveCount(0); // nothing is saved yet
      await page.getByTestId('scene-design').click();

      await expect(page.getByTestId('module-check')).toHaveCount(5);
      const create = calls.plan.find((c) => c.method === 'POST' && c.path === '/aia-plan');
      expect(create?.body).toMatchObject({ language: 'ka', lines: [{ role: 'guest', text: DESIGN_GUEST }, { role: 'aia', text: DESIGN_SAY }] });
      expect(create?.body?.canvas.modules).toHaveLength(5);
      const cards = page.getByTestId('module-card');
      await expect(cards.nth(0)).toHaveAttribute('data-status', 'IN_PROGRESS');
      await expect(cards.nth(1)).toHaveAttribute('data-status', 'LOCKED');
      await expect(page.getByTestId('progress-percent')).toHaveText('0%');
      await expect(page.getByTestId('progress-status')).toHaveText('აქტიური');
      // a later turn updates the plan and appends only the new lines
      await page.getByTestId('chat-input').fill('რამდენ ხანში დავასრულებ?');
      await page.getByTestId('send-button').click();
      await expect(page.getByTestId('subtitle-aia')).toHaveText('პასუხი: რამდენ ხანში დავასრულებ?');
      await expect.poll(() => calls.plan.filter((c) => c.method === 'POST' && c.path === '/aia-plan/messages').length).toBe(1);
      const append = calls.plan.find((c) => c.path === '/aia-plan/messages');
      expect(append?.body?.lines.map((l: { text: string }) => l.text)).toEqual(['რამდენ ხანში დავასრულებ?', 'პასუხი: რამდენ ხანში დავასრულებ?']);
      expect(calls.plan.some((c) => c.method === 'PUT' && c.path === '/aia-plan/current')).toBe(true);
    });

    test('ticking a module saves it: the server computes the progress, and ticking again undoes it', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 0 } });
      await page.goto('/dashboard/aia-demo');
      const first = page.getByTestId('module-card').nth(0).getByTestId('module-check');
      await expect(first).toHaveAttribute('aria-checked', 'false');
      await first.click();

      await expect(first).toHaveAttribute('aria-checked', 'true');
      await expect(page.getByTestId('progress-percent')).toHaveText('20%');
      await expect(page.getByTestId('progress-modules')).toHaveText('1 / 5');
      await expect(page.getByTestId('module-card').nth(0)).toHaveAttribute('data-status', 'COMPLETED');
      await expect(page.getByTestId('module-card').nth(1)).toHaveAttribute('data-status', 'IN_PROGRESS');
      const patch = calls.plan.find((c) => c.method === 'PATCH');
      expect(patch?.path).toBe(`/aia-plan/modules/${calls.saved()!.modules[0].id}`);
      expect(patch?.body).toEqual({ completed: true });

      await first.click();
      await expect(first).toHaveAttribute('aria-checked', 'false');
      await expect(page.getByTestId('progress-percent')).toHaveText('0%');
      expect(calls.plan.filter((c) => c.method === 'PATCH').map((c) => c.body)).toEqual([{ completed: true }, { completed: false }]);
    });

    test('finishing every module completes the plan', async ({ page }) => {
      await mockApi(page, { savedPlan: { done: 4 } });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('module-card').nth(4).getByTestId('module-check').click();
      await expect(page.getByTestId('progress-percent')).toHaveText('100%');
      await expect(page.getByTestId('progress-status')).toHaveText('დასრულებული');
      await expect(page.getByTestId('progress-completed-note')).toBeVisible();
      await expect(page.getByTestId('plan-pause')).toHaveCount(0); // a finished plan cannot be paused
    });

    test('a reload restores the saved plan: course, progress, conversation and teaching language - without a model call', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { language: 'de', done: 2 } });
      await page.goto('/dashboard/aia-demo');

      await expect(page.getByTestId('module-card')).toHaveCount(5);
      await expect(page.getByTestId('aia-demo-stage')).toHaveAttribute('data-language', 'de');
      await expect(page.getByTestId('progress-percent')).toHaveText('40%');
      await expect(page.getByTestId('progress-modules')).toHaveText('2 / 5');
      await expect(page.getByTestId('module-card').nth(1)).toHaveAttribute('data-status', 'COMPLETED');
      await expect(page.getByTestId('module-card').nth(2)).toHaveAttribute('data-status', 'IN_PROGRESS');
      await expect(page.getByTestId('subtitle-aia')).toHaveText(DESIGN_SAY);
      await expect(page.getByTestId('subtitle-guest')).toContainText(DESIGN_GUEST);
      await expect(page.getByTestId('canvas-diagnostic')).toHaveAttribute('data-filled', 'true');
      expect(calls.turns).toHaveLength(0); // restoring costs nothing
      // the next turn goes on in the saved language and with the restored history and canvas
      await page.getByTestId('chat-input').fill('გაგრძელება');
      await page.getByTestId('send-button').click();
      await expect(page.getByTestId('subtitle-aia')).toHaveText('პასუხი: გაგრძელება');
      expect(calls.turns[0]).toMatchObject({ language: 'de', message: 'გაგრძელება' });
      expect((calls.turns[0] as { canvas: { modules: unknown[] } }).canvas.modules).toHaveLength(5);
    });

    test('pause keeps every module as it was and blocks ticking; resume continues', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 1 } });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('plan-pause').click();

      await expect(page.getByTestId('progress-status')).toHaveText('შეჩერებული');
      await expect(page.getByTestId('progress-paused-note')).toBeVisible();
      await expect(page.getByTestId('progress-percent')).toHaveText('20%');
      const tick = page.getByTestId('module-card').nth(1).getByTestId('module-check');
      await expect(tick).toHaveAttribute('aria-disabled', 'true');
      await tick.click({ force: true }); // Playwright treats aria-disabled as "not enabled": force the click through
      expect(calls.plan.filter((c) => c.method === 'PATCH')).toHaveLength(0); // the page does not even try
      await expect(page.getByTestId('plan-resume')).toBeVisible();

      await page.reload(); // paused survives a reload
      await expect(page.getByTestId('progress-status')).toHaveText('შეჩერებული');
      await page.getByTestId('plan-resume').click();
      await expect(page.getByTestId('progress-status')).toHaveText('აქტიური');
      await expect(page.getByTestId('progress-percent')).toHaveText('20%');
      await page.getByTestId('module-card').nth(1).getByTestId('module-check').click();
      await expect(page.getByTestId('progress-percent')).toHaveText('40%');
    });

    test('"new diagnostic" asks first: cancelling (button or Escape) keeps the plan, confirming archives it', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 1 } });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('plan-new-diagnostic').click();

      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('შენახული გეგმის ჩანაცვლება?');
      await expect(page.getByTestId('confirm-cancel')).toBeFocused(); // the safe answer has the focus
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await page.getByTestId('plan-new-diagnostic').click();
      await page.getByTestId('confirm-cancel').click();
      await expect(dialog).toHaveCount(0);
      expect(calls.plan.some((c) => c.path === '/aia-plan/archive')).toBe(false);
      await expect(page.getByTestId('module-card')).toHaveCount(5);

      await page.getByTestId('plan-new-diagnostic').click();
      await page.getByTestId('confirm-yes').click();
      await expect(page.getByTestId('module-card')).toHaveCount(0);
      await expect(page.getByTestId('plan-progress')).toHaveCount(0);
      await expect(page.getByTestId('subtitles')).toContainText('აირჩიეთ სცენა');
      expect(calls.plan.filter((c) => c.path === '/aia-plan/archive')).toHaveLength(1);
      expect(calls.saved()).toBeNull();
    });

    test('changing the teaching language of a saved plan needs a confirmation; "keep my plan" changes nothing', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 1 } });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('lang-trigger').click();
      await page.getByTestId('lang-option-fr').click();

      await expect(page.getByRole('alertdialog')).toContainText('სწავლების ენის შეცვლა ახალ გეგმას იწყებს');
      await page.getByTestId('confirm-cancel').click();
      await expect(page.getByTestId('aia-demo-stage')).toHaveAttribute('data-language', 'ka');
      await expect(page.getByTestId('module-card')).toHaveCount(5);
      expect(calls.saved()).not.toBeNull();

      await page.getByTestId('lang-trigger').click();
      await page.getByTestId('lang-option-fr').click();
      await page.getByTestId('confirm-yes').click();
      await expect(page.getByTestId('aia-demo-stage')).toHaveAttribute('data-language', 'fr');
      await expect(page.getByTestId('module-card')).toHaveCount(0);
      expect(calls.saved()).toBeNull(); // the old plan was archived, a new one starts with the next course
    });

    test('the design demo does not silently replace a saved plan either', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 1 } });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('scene-design').click();
      await expect(page.getByRole('alertdialog')).toBeVisible();
      expect(calls.turns).toHaveLength(0);
      await page.getByTestId('confirm-cancel').click();
      expect(calls.saved()).not.toBeNull();
      await page.getByTestId('scene-design').click();
      await page.getByTestId('confirm-yes').click();
      await expect(page.getByTestId('subtitle-aia')).toHaveText(DESIGN_SAY);
      // The restored subtitle already shows DESIGN_SAY, so the line above can pass before the (archive, then) turn request is
      // sent: wait for the request itself instead of reading it at once.
      await expect.poll(() => calls.turns[0]).toMatchObject({ scene: 'design' });
    });

    test('the mini chat of a module is saved and comes back after a reload', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 0 } });
      await page.goto('/dashboard/aia-demo');
      const card = page.getByTestId('module-card').nth(1);
      await card.getByTestId('module-toggle').click();
      await card.getByTestId('module-ask-toggle').click();
      // what was asked before is already there
      await expect(card.getByTestId('module-chat')).toContainText('ძველი კითხვა');
      await expect(card.getByTestId('module-chat')).toContainText('ძველი პასუხი');

      await card.getByLabel('კითხვა ამ მოდულზე…').fill('საიდან დავიწყო?');
      await card.getByRole('button', { name: 'გაგზავნა' }).click();
      await expect(card.getByTestId('module-chat')).toContainText('დაიწყეთ ბანერის ზომიდან.');
      expect(calls.moduleAsks[0]).toMatchObject({ moduleId: calls.saved()!.modules[1].id, question: 'საიდან დავიწყო?' });

      await page.reload();
      const again = page.getByTestId('module-card').nth(1);
      await again.getByTestId('module-toggle').click();
      await again.getByTestId('module-ask-toggle').click();
      await expect(again.getByTestId('module-chat')).toContainText('ძველი კითხვა');
      await expect(again.getByTestId('module-chat')).toContainText('საიდან დავიწყო?');
      await expect(again.getByTestId('module-chat')).toContainText('დაიწყეთ ბანერის ზომიდან.');
    });

    test('a plan changed in another window is reloaded here, never overwritten by this window\'s older course', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 1 } });
      await page.goto('/dashboard/aia-demo');
      await expect(page.getByTestId('progress-percent')).toHaveText('20%');
      calls.swap(3); // another window: "new diagnostic", then a new plan with three modules done

      await page.getByTestId('chat-input').fill('გაგრძელება');
      await page.getByTestId('send-button').click();
      await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'planChanged'); // the page noticed and reloaded the real plan
      await expect(page.getByTestId('progress-percent')).toHaveText('60%'); // the real plan is shown now
      expect(calls.saved()!.modules.filter((m) => m.done)).toHaveLength(3); // and it was not touched
      expect(calls.plan.some((c) => c.method === 'PUT' && c.path === '/aia-plan/current')).toBe(true);
      expect(calls.plan.some((c) => c.method === 'POST' && c.path === '/aia-plan')).toBe(false); // no second plan was created
      expect(calls.plan.some((c) => c.path === '/aia-plan/archive')).toBe(false);
    });

    test('a saved plan this page did not know about is never replaced silently: the student is asked, "keep" shows it, "yes" replaces it', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 2 }, restoreFails: true });
      await page.goto('/dashboard/aia-demo');
      await expect(page.getByTestId('module-card')).toHaveCount(0); // the restore failed: the page starts empty
      await page.getByTestId('scene-design').click(); // no plan known here, so no confirmation yet ...

      const dialog = page.getByRole('alertdialog'); // ... but the server holds one: it asks before replacing it
      await expect(dialog).toContainText('თქვენს ანგარიშზე უკვე არის შენახული გეგმა');
      expect(calls.plan.some((c) => c.path === '/aia-plan/archive')).toBe(false);
      calls.heal(); // the server can be read again
      await page.getByTestId('confirm-cancel').click(); // keep it: it is shown instead of the unsaved course
      await expect(page.getByTestId('progress-percent')).toHaveText('40%');
      await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'planChanged');
      expect(calls.saved()!.modules.filter((m) => m.done)).toHaveLength(2);

      // the same situation, answered "yes": the old plan is archived and the course on screen becomes the plan
      await page.getByTestId('plan-new-diagnostic').click();
      await page.getByTestId('confirm-yes').click();
      await expect(page.getByTestId('module-card')).toHaveCount(0);
      expect(calls.saved()).toBeNull();
    });

    test('"yes, replace" archives the unknown plan and saves the new course as the plan', async ({ page }) => {
      const calls = await mockApi(page, { savedPlan: { done: 2 }, restoreFails: true });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('scene-design').click();
      await page.getByTestId('confirm-yes').click();

      await expect(page.getByTestId('progress-percent')).toHaveText('0%'); // a new plan, no progress
      await expect(page.getByTestId('module-check')).toHaveCount(5);
      const archive = calls.plan.find((c) => c.path === '/aia-plan/archive');
      expect(archive?.body).toEqual({}); // no id: the page never saw that plan
      expect(calls.plan.filter((c) => c.method === 'POST' && c.path === '/aia-plan')).toHaveLength(2); // refused once, then saved
    });

    test('while the first save is still in flight the plan already counts: starting over asks first and archives after it', async ({ page }) => {
      const calls = await mockApi(page, { planCreateDelayMs: 1500 });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('sound-toggle').click(); // no voice: the next click comes right after the turn
      await page.getByTestId('scene-design').click();
      await expect(page.getByTestId('module-card')).toHaveCount(5); // the turn is done, the plan is still being saved
      await expect(page.getByTestId('plan-progress')).toHaveCount(0);

      await page.getByTestId('reset-demo').click();
      await expect(page.getByRole('alertdialog')).toBeVisible(); // asked, although the save has not answered yet
      await page.getByTestId('confirm-yes').click();
      await expect(page.getByTestId('module-card')).toHaveCount(0);
      await expect(page.getByTestId('plan-progress')).toHaveCount(0);
      expect(calls.saved()).toBeNull(); // saved first, archived right after: nothing is left behind on the server
      const order = calls.plan.filter((c) => (c.method === 'POST' && c.path === '/aia-plan') || c.path === '/aia-plan/archive').map((c) => c.path);
      expect(order).toEqual(['/aia-plan', '/aia-plan/archive']);
    });

    test('a failing save only shows a quiet notice: the demo and the canvas keep working', async ({ page }) => {
      await mockApi(page, { planFailure: true });
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('scene-design').click();
      await expect(page.getByTestId('module-card')).toHaveCount(5);
      await expect(page.getByTestId('notice')).toHaveAttribute('data-notice', 'saveFailed');
      await expect(page.getByTestId('module-check')).toHaveCount(0); // nothing was saved, so nothing is tickable
      await expect(page.getByTestId('plan-progress')).toHaveCount(0);
      await expect(page.getByTestId('voice-orb')).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
      await expect(page.getByTestId('chat-input')).toBeEnabled();
    });
  });

  test('a non-admin does not get the stage', async ({ page }) => {
    await mockApi(page, { user: STUDENT });
    await page.goto('/dashboard/aia-demo');
    await expect(page.getByText('ეს გვერდი მხოლოდ ადმინისტრატორებისთვისაა.')).toBeVisible();
    await expect(page.getByTestId('aia-demo-stage')).toHaveCount(0);
  });

  test('layout: 40/60 columns on a desktop, stacked on a phone, no horizontal scroll', async ({ page }) => {
    await mockApi(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-design').click();
    await expect(page.getByTestId('module-card')).toHaveCount(5);
    const left = await page.getByTestId('voice-panel').boundingBox();
    const right = await page.getByTestId('lego-canvas').boundingBox();
    expect(left && right).toBeTruthy();
    const share = left!.width / (left!.width + right!.width);
    expect(share).toBeGreaterThan(0.36);
    expect(share).toBeLessThan(0.44);
    expect(Math.abs(left!.y - right!.y)).toBeLessThan(40); // side by side
    expect(await noHorizontalScroll(page)).toBe(true);

    await page.setViewportSize({ width: 375, height: 800 });
    await expect(page.getByTestId('plan-progress')).toBeVisible();
    await page.reload(); // the saved plan comes back by itself
    await expect(page.getByTestId('module-card')).toHaveCount(5);
    const phoneLeft = await page.getByTestId('voice-panel').boundingBox();
    const phoneRight = await page.getByTestId('lego-canvas').boundingBox();
    expect(phoneRight!.y).toBeGreaterThan(phoneLeft!.y + phoneLeft!.height - 5); // canvas below the voice panel
    expect(phoneLeft!.width).toBeLessThanOrEqual(375);
    expect(await noHorizontalScroll(page)).toBe(true);
    // The site's scroll-reveal must never hide canvas items that start below the fold on a phone.
    await page.waitForTimeout(300);
    expect(await page.locator('[data-testid="aia-demo-stage"] .mv-pre').count()).toBe(0);
  });

  test.describe('real microphone pipeline (Chromium fake device)', () => {
    test('speaking records a WAV, sends it to speech-to-text, and the transcript becomes the next turn', async ({ page }) => {
      const calls = await mockApi(page);
      await page.goto('/dashboard/aia-demo');
      await page.getByTestId('mic-button').click();
      await expect(orb(page)).toHaveAttribute('data-state', 'listening');
      await expect(page.getByTestId('orb-status')).toHaveText('გისმენთ');
      await page.waitForTimeout(1200); // a moment of the fake device's tone
      await page.getByTestId('mic-button').click();

      await expect(page.getByTestId('subtitle-guest')).toContainText('მინდა გრაფიკული დიზაინი');
      await expect(page.getByTestId('subtitle-aia')).toHaveText('პასუხი: მინდა გრაფიკული დიზაინი');
      expect(calls.stt).toHaveLength(1);
      expect(calls.stt[0]).toMatchObject({ contentType: 'audio/wav', head: 'RIFF', lang: 'ka' });
      expect(calls.stt[0].bytes).toBeGreaterThan(16_000); // well over a second of 16 kHz / 16-bit audio
      expect(calls.turns[0]).toMatchObject({ message: 'მინდა გრაფიკული დიზაინი' });
      await expect(page.getByTestId('canvas-modules')).toHaveAttribute('data-filled', 'true');
    });
  });

  test('respects reduced motion (no animation loop, still renders every state)', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/dashboard/aia-demo');
    await page.getByTestId('scene-who').click();
    await expect(page.getByTestId('subtitle-aia')).toHaveText(WHO_SAY);
    await expect(orb(page)).toHaveAttribute('data-state', 'ready', { timeout: 10_000 });
    expect(errors).toEqual([]);
  });
});
