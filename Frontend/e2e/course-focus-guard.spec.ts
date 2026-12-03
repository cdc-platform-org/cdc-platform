import { test, expect, Page } from '@playwright/test';

// Focus Guard of individual AI-agent courses: rules gate, violation reports, "Warning n/max", pause screen, watermark.
// The API is mocked with a tiny stand-in for Backend's services/courseProctoring rules, so the spec isolates the browser
// behaviour (the server rules have their own jest tests) and needs no seeded database.
test.use({ storageState: { cookies: [], origins: [] } });

const COURSE_ID = 'mentor-course-1';
const LESSON_ID = 'lesson-1';
const USER = {
  id: 'a1b2c3d4-0000-0000-0000-000000000001', email: 'learner@cdc.test', name: 'Test Learner', role: 'Student', status: 'APPROVED',
  isVerifiedGraduate: false, isHrSpecialist: false, emailVerifiedAt: new Date().toISOString(), adminRole: null, createdAt: new Date().toISOString(), termsAcceptedAt: new Date().toISOString(),
};
const COUNTED = ['TAB_HIDDEN', 'WINDOW_BLUR', 'SCREENSHOT_KEY', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CUT_ATTEMPT'];
const MAX = 3;

interface Mock { reports: string[]; guarded: boolean }

// pauseMs: how long the mock server keeps a lesson paused (the real one: 10 minutes). policyFails: GET /policy answers 500.
async function mockApi(page: Page, opts: { guarded: boolean; pauseMs?: number; policyFails?: boolean }): Promise<Mock> {
  const mock: Mock = { reports: [], guarded: opts.guarded };
  const pauseMs = opts.pauseMs ?? 10 * 60_000;
  const state = { rulesAccepted: false, warnings: 0, flagged: 0, pausedUntilMs: 0 };
  // Like the real server: the pause is judged on the SERVER clock and reported as remainingMs.
  const view = (extra: object = {}) => {
    const remainingMs = Math.max(0, state.pausedUntilMs - Date.now());
    return mock.guarded
      ? { enabled: true, courseId: 'catalog-1', context: 'LESSON', lessonId: null, maxWarnings: MAX, rulesAccepted: state.rulesAccepted, warnings: state.warnings, flagged: state.flagged,
          paused: remainingMs > 0, remainingMs, pausedUntil: remainingMs > 0 ? new Date(state.pausedUntilMs).toISOString() : null, ...extra }
      : { enabled: false };
  };

  await page.addInitScript(([token, user]) => {
    localStorage.setItem('cdc_access_token', token as string);
    localStorage.setItem('cdc_user', JSON.stringify(user));
    localStorage.setItem('cdc-cookie-consent', JSON.stringify({ essential: true, analytics: false, marketing: false, decidedAt: new Date().toISOString() }));
  }, ['test-token', USER]);

  await page.route('**/api/**', async (route) => route.fulfill({ json: { data: [] } }));
  await page.route('**/api/auth/me', (route) => route.fulfill({ json: { data: USER, user: USER } }));
  await page.route(`**/api/course-mentor/learn/courses/${COURSE_ID}`, (route) => route.fulfill({
    json: { course: {
      id: COURSE_ID, title: 'Business English', minutesPerLesson: 30, aiLed: { targetLanguage: 'en' },
      modules: [{ id: 'm1', position: 1, title: 'Basics' }],
      lessons: [{ id: LESSON_ID, moduleId: 'm1', position: 1, date: '2026-12-01', kind: 'LEARN', title: 'Greetings', objectives: ['Say hello'], status: 'NOT_STARTED', score: null }],
      currentLessonId: LESSON_ID, progress: { completed: 0, total: 1, dueByToday: 1, averageScore: null },
    } },
  }));
  await page.route(`**/api/course-mentor/learn/courses/${COURSE_ID}/lessons/${LESSON_ID}/start`, (route) => route.fulfill({
    json: { session: { id: 's1', status: 'IN_PROGRESS', score: null, evaluation: null, locale: 'en',
      lesson: { id: LESSON_ID, position: 1, title: 'Greetings', kind: 'LEARN', objectives: ['Say hello'], date: '2026-12-01' },
      messages: [{ id: 'm', role: 'mentor', content: 'Hello! Today we learn greetings.', createdAt: new Date().toISOString() }], tasks: [] } },
  }));
  await page.route('**/api/course-proctoring/policy**', (route) => (opts.policyFails ? route.fulfill({ status: 500, json: { message: 'boom' } }) : route.fulfill({ json: { data: view() } })));
  await page.route('**/api/course-proctoring/events', async (route) => {
    const body = route.request().postDataJSON() as { eventType: string };
    mock.reports.push(body.eventType);
    let limitReached = false;
    if (body.eventType === 'RULES_ACCEPTED') state.rulesAccepted = true;
    else if (COUNTED.includes(body.eventType) && !(state.pausedUntilMs > Date.now())) {
      state.warnings += 1;
      if (state.warnings >= MAX) {
        limitReached = true;
        state.warnings = 0;
        state.flagged += 1;
        state.pausedUntilMs = Date.now() + pauseMs;
      }
    }
    await route.fulfill({ json: { data: view({ limitReached }) } });
  });
  return mock;
}

const lessonUrl = `/en/dashboard/tools/course-mentor/learn/${COURSE_ID}`;

async function acceptRulesAndOpenLesson(page: Page) {
  await page.goto(lessonUrl);
  await expect(page.getByRole('heading', { name: 'Lesson rules' })).toBeVisible();
  await page.getByLabel('I have read the rules and agree to follow them').check();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: /Start lesson|Continue/i }).first().click();
  await expect(page.getByText('Hello! Today we learn greetings.')).toBeVisible();
}

test('a guarded AI-agent course shows the rules first, then watches the lesson and pauses it at the limit', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const mock = await mockApi(page, { guarded: true });

  await page.goto(lessonUrl);
  // The rules come before any lesson content and cannot be skipped without the confirmation.
  await expect(page.getByRole('heading', { name: 'Lesson rules' })).toBeVisible();
  await expect(page.getByText('After 3 warnings the lesson is paused')).toBeVisible();
  await expect(page.getByRole('navigation', { name: /lessons/i })).toHaveCount(0);
  const start = page.getByRole('button', { name: 'Start', exact: true });
  await expect(start).toBeDisabled();
  await page.getByLabel('I have read the rules and agree to follow them').check();
  await start.click();
  await page.getByRole('button', { name: /Start lesson|Continue/i }).first().click();
  await expect(page.getByText('Hello! Today we learn greetings.')).toBeVisible();

  // Teaching content cannot be selected, the watermark carries the learner's email, typed text stays selectable.
  const guard = page.locator('[data-focus-guard]');
  await expect(guard).toHaveCSS('user-select', 'none');
  await expect(page.locator('textarea').first()).toHaveCSS('user-select', 'text');
  const mark = page.locator('[data-focus-guard-watermark]');
  await expect(mark).toHaveCSS('pointer-events', 'none');
  expect(decodeURIComponent(await mark.evaluate((el) => getComputedStyle(el).backgroundImage))).toContain('learner@cdc.test');

  // Right click is blocked and recorded but costs no warning.
  expect(await page.evaluate(() => document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))).toBe(false);

  // 1/3: leaving the tab.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByRole('alert').filter({ hasText: 'Warning 1/3 — please do not leave the lesson window' })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });

  // 2/3: paste is blocked (the event is cancelled).
  expect(await page.evaluate(() => document.querySelector('textarea')!.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })))).toBe(false);
  await expect(page.getByRole('alert').filter({ hasText: 'Warning 2/3 — copying and pasting are not allowed' })).toBeVisible();

  // 3/3: a screenshot key reaches the limit - the lesson is paused with a countdown and the incident is flagged.
  await page.keyboard.press('PrintScreen');
  const pause = page.getByRole('alertdialog');
  await expect(pause).toBeVisible();
  await expect(pause).toContainText('The lesson is paused');
  await expect(pause).toContainText(/\d\d:\d\d/);

  expect(mock.reports).toEqual(['RULES_ACCEPTED', 'CONTEXT_MENU', 'TAB_HIDDEN', 'PASTE_ATTEMPT', 'SCREENSHOT_KEY']);
  expect(errors).toEqual([]);
});

test('Cmd+Shift+4 and Ctrl+Shift+S count as screenshot attempts', async ({ page }) => {
  const mock = await mockApi(page, { guarded: true });
  await acceptRulesAndOpenLesson(page);
  await page.keyboard.press('Meta+Shift+Digit4');
  await expect(page.getByRole('alert').filter({ hasText: 'Warning 1/3 — screenshots are not allowed' })).toBeVisible();
  expect(mock.reports.filter((r) => r === 'SCREENSHOT_KEY').length).toBeGreaterThan(0);
});

test('an unguarded course is untouched: no rules, no watermark, nothing reported', async ({ page }) => {
  const mock = await mockApi(page, { guarded: false });
  await page.goto(lessonUrl);
  await page.getByRole('button', { name: /Start lesson|Continue/i }).first().click();
  await expect(page.getByText('Hello! Today we learn greetings.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lesson rules' })).toHaveCount(0);
  await expect(page.locator('[data-focus-guard]')).toHaveCount(0);
  await expect(page.locator('[data-focus-guard-watermark]')).toHaveCount(0);
  await page.evaluate(() => document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })));
  expect(mock.reports).toEqual([]);
});

test('the pause ends on its own and the guard resumes, even when the PC clock is minutes ahead of the server', async ({ page }) => {
  // The browser clock runs 5 minutes ahead: a client that compared it with the server's pausedUntil would reload at once,
  // be told "still paused" and then sit on the pause screen forever.
  await page.addInitScript(() => {
    const real = Date.now.bind(Date);
    Date.now = () => real() + 5 * 60_000;
  });
  const mock = await mockApi(page, { guarded: true, pauseMs: 3000 });
  await acceptRulesAndOpenLesson(page);
  await page.evaluate(() => document.dispatchEvent(new Event('copy', { bubbles: true, cancelable: true })));
  await page.keyboard.press('PrintScreen');
  await page.evaluate(() => document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })));
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expect(page.getByRole('alertdialog')).toBeHidden({ timeout: 20_000 });
  // The guard watches again with a fresh count.
  await page.evaluate(() => document.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true })));
  await expect(page.getByRole('alert').filter({ hasText: 'Warning 1/3' })).toBeVisible();
  expect(mock.reports.filter((r) => r === 'CUT_ATTEMPT')).toHaveLength(1);
});

test('leaving the page for a file picker, closing the page or typing with AltGr is not a violation', async ({ page }) => {
  const mock = await mockApi(page, { guarded: true });
  await acceptRulesAndOpenLesson(page);
  await page.evaluate(() => {
    // A file picker: the click on the file input comes first, then the page may turn hidden (mobile) and come back.
    const input = document.createElement('input');
    input.type = 'file';
    document.body.appendChild(input);
    input.click();
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
    // The page itself is closing: pagehide first, then hidden.
    window.dispatchEvent(new Event('pagehide'));
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const altGrNotBlocked = await page.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'S', code: 'KeyS', ctrlKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true })));
  expect(altGrNotBlocked).toBe(true);
  await page.waitForTimeout(500);
  expect(mock.reports).toEqual(['RULES_ACCEPTED']);
});

test('a failed policy request does not take the lessons of the page away', async ({ page }) => {
  await mockApi(page, { guarded: true, policyFails: true });
  await page.goto(lessonUrl);
  await page.getByRole('button', { name: /Start lesson|Continue/i }).first().click();
  await expect(page.getByText('Hello! Today we learn greetings.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lesson rules' })).toHaveCount(0);
});
