import { test, expect, Page } from '@playwright/test';

// UI test of Aia's 4-skill language teacher (/dashboard/language-teacher) with
// the whole API mocked at the network layer: it needs no seeded user, no AI key
// and no Simli/Azure account, so it checks only what the browser owns —
// the language "lego", the four tabs, the Georgian presentation demo, the
// daily-limit notices and that leaving Speaking never leaves a video session
// behind. (Server-side limits are covered by Backend jest suites.)

const TOKEN_KEY = 'cdc_access_token';
const USER_KEY = 'cdc_user';

const ADMIN = {
  id: 'e2e-admin',
  name: 'E2E Admin',
  email: 'e2e-admin@cdc.test',
  role: 'Student',
  status: 'APPROVED',
  adminRole: 'MANAGER',
  termsAcceptedAt: '2026-01-01T00:00:00.000Z',
};

const USAGE = {
  day: '2026-11-27',
  usage: { llmPromptTokens: 2000, llmCompletionTokens: 400, ttsChars: 1200, sttSeconds: 0, videoSeconds: 180, practiceRounds: 3 },
  costUsd: { llm: 0.0005, speech: 0.0192, video: 0.15, total: 0.1697 },
  limits: { videoSeconds: 600, ttsChars: 20000, practiceRounds: 40, maxCostUsd: 1.5 },
  remaining: { videoSeconds: 420, ttsChars: 18800, practiceRounds: 37, costUsd: 1.3303 },
};

const CONFIG = {
  sourceLanguages: ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'].map((code) => ({ code })),
  targetLanguages: [
    { code: 'en', speechLocale: 'en-US', needsRomanization: false },
    { code: 'de', speechLocale: 'de-DE', needsRomanization: false },
    { code: 'zh', speechLocale: 'zh-CN', needsRomanization: true },
    { code: 'tr', speechLocale: 'tr-TR', needsRomanization: false },
    { code: 'fr', speechLocale: 'fr-FR', needsRomanization: false },
  ],
  levels: ['A1', 'A2', 'B1', 'B2', 'C1'],
  skills: ['speaking', 'listening', 'reading', 'writing'],
  aiAvailable: true,
  speechAvailable: true,
  videoAvailable: true,
  videoIdleSeconds: 75,
  usage: USAGE,
};

const MCQ = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `Question ${i + 1}?`, options: { A: 'one', B: 'two', C: 'three', D: 'four' } }));

interface Calls {
  attempts: Record<string, unknown>[];
  demoAsk: Record<string, unknown>[];
  speech: Record<string, unknown>[];
  scriptLangs: string[];
  videoSessions: number;
}

/** Mocks every API the page can reach. `limitOnSpeech` makes /live-avatar/speech answer the daily voice limit. */
async function mockApi(page: Page, opts: { limitOnSpeech?: boolean } = {}): Promise<Calls> {
  const calls: Calls = { attempts: [], demoAsk: [], speech: [], scriptLangs: [], videoSessions: 0 };
  await page.addInitScript(
    ([tokenKey, userKey, user]) => {
      window.localStorage.setItem(tokenKey as string, 'e2e-token');
      window.localStorage.setItem(userKey as string, JSON.stringify(user));
    },
    [TOKEN_KEY, USER_KEY, ADMIN]
  );

  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^.*\/api/, '');
    const json = (status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

    if (path === '/auth/me') return json(200, { user: ADMIN });
    if (path === '/aia-teacher/config') return json(200, { data: CONFIG });
    if (path === '/aia-teacher/usage') return json(200, { data: USAGE });
    if (path === '/aia-teacher/progress') return json(200, { data: { skills: [{ skill: 'LISTENING', attempts: 2, averageScore: 84, bestScore: 100 }], recentMistakes: [], recent: [] } });
    if (path === '/aia-teacher/demo/script') {
      const lang = url.searchParams.get('lang') ?? 'ka';
      calls.scriptLangs.push(lang);
      return json(200, { data: { intro: `INTRO-${lang}: გამარჯობა! მე ვარ აია.`, closing: `CLOSING-${lang}: ძვირფასო ჟიურის წევრებო, მადლობა.` } });
    }
    if (path === '/aia-teacher/demo/ask') {
      const body = request.postDataJSON() as Record<string, unknown>;
      calls.demoAsk.push(body);
      // Like the real API: an explicit reply language wins for this answer and brings a short line back in Georgian.
      const replyLanguage = body.replyLanguage as string | undefined;
      return json(200, {
        data: {
          answer: replyLanguage ? `ANSWER-${replyLanguage}: Guten Tag!` : 'ჩინურად „გამარჯობა“ ასე ითქმის.',
          answerLanguage: replyLanguage ?? 'ka',
          returnLine: replyLanguage ? 'RETURN-ka: ახლა ისევ ქართულად.' : null,
          example: { text: '你好', romanization: 'nǐ hǎo', explanation: 'ესალმებიან ერთმანეთს.' },
          wantsToClose: String(body.question).includes('thanks'),
        },
        usage: USAGE,
      });
    }
    if (path === '/aia-teacher/attempts') {
      const body = request.postDataJSON() as { skill: string };
      calls.attempts.push(body);
      const content =
        body.skill === 'listening'
          ? { title: 'Im Cafe', script: 'Guten Tag. Einen Kaffee, bitte.', romanization: null, translation: 'დილა მშვიდობისა. ყავა, გეთაყვა.', questions: MCQ(3) }
          : body.skill === 'reading'
            ? { title: 'Mein Tag', text: 'Ich gehe zur Arbeit.', romanization: null, glossary: [{ term: 'Arbeit', meaning: 'სამუშაო' }, { term: 'gehen', meaning: 'სიარული' }, { term: 'ich', meaning: 'მე' }], contextNotes: 'ყოველდღიური ფრაზა.', questions: MCQ(3) }
            : body.skill === 'writing'
              ? { title: 'Ein Satz', taskText: 'დაწერეთ ერთი წინადადება.', targetInstructions: 'Schreibe einen Satz.', minWords: 5, hints: ['აწმყო'] }
              : { scenario: 'კაფეში ხართ.', opening: 'Guten Tag! Wie heisst du?', romanization: null };
      return json(201, { data: { attemptId: `attempt-${calls.attempts.length}`, skill: body.skill, content }, usage: USAGE });
    }
    if (/^\/aia-teacher\/attempts\/[^/]+\/submit$/.test(path)) {
      return json(200, { data: { score: 67, feedback: { results: [0, 1, 2].map((index) => ({ index, correct: index !== 1, correctAnswer: 'B', explanation: 'ახსნა.' })) }, mistakes: [] }, usage: USAGE });
    }
    if (path === '/live-avatar/speech') {
      calls.speech.push(request.postDataJSON() as Record<string, unknown>);
      if (opts.limitOnSpeech) return json(429, { message: 'Daily voice characters are used up.', code: 'TTS_LIMIT', suggest: 'text' });
      return route.fulfill({ status: 200, contentType: 'application/octet-stream', body: Buffer.alloc(3200) });
    }
    if (path === '/live-avatar/session') {
      calls.videoSessions += 1;
      return json(429, { message: 'Daily live-video minutes are used up.', code: 'VIDEO_LIMIT', suggest: 'light' });
    }
    return json(200, { data: {} });
  });
  return calls;
}

const open = async (page: Page, locale = 'en') => {
  await page.goto(`/${locale}/dashboard/language-teacher`);
  await expect(page.getByRole('tablist')).toBeVisible({ timeout: 20000 });
};

test.describe('Aia language teacher', () => {
  test('shows the language lego, the four skills and today\'s usage with all three cost components', async ({ page }) => {
    await mockApi(page);
    await open(page);
    // Explanation language follows the UI language; target languages come from the backend list.
    await expect(page.getByLabel('Aia explains in')).toHaveValue('en');
    const targets = page.getByLabel('I want to learn');
    await expect(targets.locator('option')).toHaveCount(5);
    for (const skill of ['Speaking', 'Listening', 'Reading', 'Writing']) await expect(page.getByRole('tab', { name: skill })).toBeVisible();
    const usage = page.getByRole('region', { name: "Today's usage" });
    await expect(usage).toContainText('3 / 10 min');
    await expect(usage).toContainText('1200 / 20000 characters');
    await expect(usage).toContainText('AI text $0.0005');
    await expect(usage).toContainText('Voice $0.0192');
    await expect(usage).toContainText('Video $0.15');
  });

  test('the explanation language can be changed at any time and the target language is sent with the exercise', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page);
    await page.getByLabel('Aia explains in').selectOption('ka');
    await page.getByLabel('I want to learn').selectOption('de');
    await page.getByRole('tab', { name: 'Reading' }).click();
    await page.getByRole('button', { name: 'Start reading exercise' }).click();
    await expect(page.getByRole('heading', { name: 'Mein Tag' })).toBeVisible();
    expect(calls.attempts[0]).toMatchObject({ skill: 'reading', sourceLanguage: 'ka', targetLanguage: 'de' });
    // Switch the explanation language while the exercise is open: it stays, no reset.
    await page.getByLabel('Aia explains in').selectOption('fr');
    await expect(page.getByRole('heading', { name: 'Mein Tag' })).toBeVisible();
  });

  test('listening: audio buttons at two tempos, answers graded on the server', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page);
    await page.getByRole('tab', { name: 'Listening' }).click();
    await page.getByRole('button', { name: 'Start listening exercise' }).click();
    await expect(page.getByRole('button', { name: 'Play slowly' })).toBeVisible();
    await page.getByRole('button', { name: 'Play slowly' }).click();
    await expect.poll(() => calls.speech.length).toBe(1);
    // English UI -> explanation language English, so the first other target (German) is preselected.
    expect(calls.speech[0]).toMatchObject({ lang: 'de', speed: 'slow' });
    for (let i = 0; i < 3; i++) await page.getByRole('radiogroup').nth(i).getByRole('radio').first().check();
    await page.getByRole('button', { name: 'Check answers' }).click();
    await expect(page.getByText('Score: 67%')).toBeVisible();
  });

  test('a voice limit (429) turns the listening exercise into a text exercise with a clear notice', async ({ page }) => {
    await mockApi(page, { limitOnSpeech: true });
    await open(page);
    await page.getByRole('tab', { name: 'Listening' }).click();
    await page.getByRole('button', { name: 'Start listening exercise' }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: "Today's voice limit is reached" })).toBeVisible();
    await expect(page.getByText('Guten Tag. Einen Kaffee, bitte.')).toBeVisible();
  });

  test('Georgian presentation demo: intro, a question with a target-language example, then the thanks to the jury', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page, 'ka');
    // Georgian is the explanation language in the demo.
    await expect(page.getByLabel('აია განმარტავს ენაზე')).toHaveValue('ka');
    await page.getByLabel('მინდა ვისწავლო').selectOption('zh');
    await page.getByRole('button', { name: 'პრეზენტაციის დემო' }).click();

    await page.getByRole('button', { name: 'აიას გაცნობა' }).click();
    await expect(page.getByText('INTRO-ka: გამარჯობა! მე ვარ აია.')).toBeVisible();
    expect(calls.scriptLangs).toEqual(['ka']);
    await expect.poll(() => calls.speech.length).toBeGreaterThan(0);
    expect(calls.speech[0]).toMatchObject({ lang: 'ka' }); // spoken in Georgian

    await page.getByPlaceholder('დაუსვით აიას კითხვა...').fill('აჩვენეთ ჩინურის მაგალითი');
    await page.getByRole('button', { name: 'კითხვა' }).click();
    await expect(page.getByText('ჩინურად „გამარჯობა“ ასე ითქმის.')).toBeVisible();
    await expect(page.getByText('你好')).toBeVisible();
    await expect(page.getByText('ესალმებიან ერთმანეთს.')).toBeVisible();
    expect(calls.demoAsk[0]).toMatchObject({ sourceLanguage: 'ka', targetLanguage: 'zh' });
    // The example is spoken in the target language, its explanation again in Georgian.
    await expect.poll(() => calls.speech.map((s) => s.lang)).toEqual(expect.arrayContaining(['ka', 'zh']));

    await page.getByRole('button', { name: 'მადლობა ჟიურის' }).click();
    await expect(page.getByText('CLOSING-ka: ძვირფასო ჟიურის წევრებო, მადლობა.')).toBeVisible();
    // After the thanks the question box is gone until a new demo starts.
    await expect(page.getByPlaceholder('დაუსვით აიას კითხვა...')).toHaveCount(0);
    await page.getByRole('button', { name: 'ახალი დემო' }).click();
    await expect(page.getByPlaceholder('დაუსვით აიას კითხვა...')).toBeVisible();
  });

  test('a guest who just starts talking first meets the introduction, and "thanks" triggers the closing', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page, 'ka');
    await page.getByRole('button', { name: 'პრეზენტაციის დემო' }).click();
    await page.getByPlaceholder('დაუსვით აიას კითხვა...').fill('thanks, that is all');
    await page.getByRole('button', { name: 'კითხვა' }).click();
    await expect(page.getByText('INTRO-ka: გამარჯობა! მე ვარ აია.')).toBeVisible();
    await expect(page.getByText('CLOSING-ka: ძვირფასო ჟიურის წევრებო, მადლობა.')).toBeVisible();
    expect(calls.demoAsk).toHaveLength(1);
  });

  test('quick language switch: one answer in the chosen language and voice, a line back in Georgian, then Georgian again', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page, 'ka');
    await page.getByRole('button', { name: 'პრეზენტაციის დემო' }).click();
    await page.getByRole('button', { name: 'აიას გაცნობა' }).click();
    await expect.poll(() => calls.speech.length).toBe(1); // the Georgian introduction

    const switcher = page.getByRole('group', { name: 'პასუხი ენაზე' });
    await switcher.getByRole('button').nth(1).click(); // en de zh tr fr -> German
    await expect(switcher.getByRole('button').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await page.getByPlaceholder('დაუსვით აიას კითხვა...').fill('რა ოთხ უნარს ასწავლი?');
    await page.getByRole('button', { name: 'კითხვა' }).click();

    await expect(page.getByText('ANSWER-de: Guten Tag!')).toBeVisible();
    await expect(page.getByText('RETURN-ka: ახლა ისევ ქართულად.')).toBeVisible();
    expect(calls.demoAsk[0]).toMatchObject({ replyLanguage: 'de' });
    // intro (ka), answer (de), example (target en), its explanation (ka), the line back (ka)
    await expect.poll(() => calls.speech.map((s) => s.lang)).toEqual(['ka', 'de', 'en', 'ka', 'ka']);

    // The switch is spent: the next question carries no reply language and the chip is off again.
    await expect(switcher.getByRole('button').nth(1)).toHaveAttribute('aria-pressed', 'false');
    await page.getByPlaceholder('დაუსვით აიას კითხვა...').fill('და ხარჯები?');
    await page.getByRole('button', { name: 'კითხვა' }).click();
    await expect.poll(() => calls.demoAsk.length).toBe(2);
    expect(calls.demoAsk[1].replyLanguage).toBeUndefined();
  });

  test('light humour is on by default, can be switched off, and a joke is one tap away', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page, 'ka');
    await page.getByRole('button', { name: 'პრეზენტაციის დემო' }).click();
    const humor = page.getByRole('checkbox', { name: 'მსუბუქი იუმორი' });
    await expect(humor).toBeChecked();

    await page.getByRole('button', { name: 'მითხარით მსუბუქი ხუმრობა ენების სწავლაზე' }).click();
    await expect.poll(() => calls.demoAsk.length).toBe(1);
    expect(calls.demoAsk[0]).toMatchObject({ humor: true, question: 'მითხარით მსუბუქი ხუმრობა ენების სწავლაზე' });

    await humor.uncheck();
    await page.getByPlaceholder('დაუსვით აიას კითხვა...').fill('როგორ აკონტროლებთ ხარჯებს?');
    await page.getByRole('button', { name: 'კითხვა' }).click();
    await expect.poll(() => calls.demoAsk.length).toBe(2);
    expect(calls.demoAsk[1]).toMatchObject({ humor: false });
  });

  test('Presentation mode opens the Georgian demo from any tab, and the deep link does the same', async ({ page }) => {
    await mockApi(page);
    await open(page, 'en');
    await page.getByRole('tab', { name: 'Listening' }).click();
    await page.getByRole('button', { name: 'Presentation mode' }).click();
    await expect(page.getByRole('tab', { name: 'Speaking' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('button', { name: 'Presentation demo' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Aia introduces herself' })).toBeVisible();
    // The presentation language is Georgian unless the presenter picked one themselves.
    await expect(page.getByLabel('Aia explains in')).toHaveValue('ka');

    await page.goto('/en/dashboard/language-teacher?mode=presentation');
    await expect(page.getByRole('button', { name: 'Aia introduces herself' })).toBeVisible({ timeout: 20000 });
  });

  test('video is off by default; when the daily video minutes are gone Aia continues with voice only and says so', async ({ page }) => {
    const calls = await mockApi(page);
    await open(page);
    // Voice-only until the learner asks for video: no Simli session was requested.
    await expect(page.getByRole('button', { name: 'Voice only' })).toHaveAttribute('aria-pressed', 'true');
    expect(calls.videoSessions).toBe(0);
    await page.getByRole('button', { name: 'Live video' }).click();
    await page.getByRole('button', { name: 'Start conversation' }).click();
    await expect(page.getByText('Guten Tag! Wie heisst du?')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: "Today's live-video minutes are used up" })).toBeVisible();
    expect(calls.videoSessions).toBe(1);
    await expect(page.getByRole('button', { name: 'Voice only' })).toHaveAttribute('aria-pressed', 'true');
  });
});
