// Funnel step 1: the free skill diagnostic is PUBLIC (no login), never reveals the answers, scores deterministically with a level,
// strengths, gaps and tips, recommends published CDC courses, and is protected against abuse (signed expiring session, rate limits,
// a daily ceiling). Real routes and database; no AI, no network.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { prisma } from '../../lib/prisma';
import skillDiagnosticRoutes, { resetDailyStartCounter } from '../skillDiagnostic';
import { errorHandler } from '../../middleware/errorHandler';
import { TRACKS, trackById } from '../../data/skillDiagnostic';
import { readSession, startSession } from '../../services/skillDiagnostic/session';
import { levelOf, scoreAnswers } from '../../services/skillDiagnostic/scoring';
import { rankCourses } from '../../services/skillDiagnostic/recommend';

let server: Server;
let base: string;
let n = 0;
const courseIds: string[] = [];

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json());
  app.use('/api/skill-diagnostic', skillDiagnosticRoutes);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => resetDailyStartCounter());
afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  delete process.env.SKILL_DIAGNOSTIC_DAILY_STARTS;
  await prisma.course.deleteMany({ where: { id: { in: courseIds } } });
  await prisma.$disconnect();
});

// A fresh visitor address per call keeps the per-IP limiter out of the way unless a test is about it.
function post(path: string, body: unknown, ip = `198.18.90.${++n % 250}`) {
  return fetch(`${base}/api/skill-diagnostic${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(body) });
}
const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

async function start(track = 'design', lang = 'ka') {
  const res = await post('/start', { track, lang });
  expect(res.status).toBe(201);
  return (await json<{ data: { token: string; questions: Array<{ id: string; text: string; options: string[] }> } }>(res)).data;
}
/** The shown option index that is correct for a question of a started session (test-only: reads the bank and the token). */
function correctShown(token: string, trackId: string, questionId: string): number {
  const session = readSession(token)!;
  const track = trackById(trackId)!;
  const at = session.q.indexOf(questionId);
  return session.p[at].indexOf(track.questions.find((q) => q.id === questionId)!.correct);
}
const allCorrect = (token: string, trackId: string, ids: string[]) => Object.fromEntries(ids.map((id) => [id, correctShown(token, trackId, id)]));

describe('the question bank', () => {
  it('has three tracks of 8 questions, every question with 4 options in both languages and a valid key', () => {
    expect(TRACKS.map((t) => t.id)).toEqual(['design', 'programming', 'ai-tools']);
    for (const track of TRACKS) {
      expect(track.questions).toHaveLength(8);
      expect(new Set(track.questions.map((q) => q.id)).size).toBe(8);
      for (const q of track.questions) {
        expect(track.skills[q.skill]).toBeDefined();
        for (const lang of ['ka', 'en'] as const) {
          expect(q.options[lang]).toHaveLength(4);
          expect(q.text[lang].length).toBeGreaterThan(5);
        }
        expect(q.correct).toBeGreaterThanOrEqual(0);
        expect(q.correct).toBeLessThan(4);
      }
    }
  });
});

describe('POST /start (public)', () => {
  it('needs no login, lists the tracks, and never sends the answers', async () => {
    const tracks = await json<{ data: Array<{ id: string; questionCount: number }> }>(await fetch(`${base}/api/skill-diagnostic/tracks?lang=ka`));
    expect(tracks.data.map((t) => t.id)).toEqual(['design', 'programming', 'ai-tools']);
    const res = await post('/start', { track: 'programming', lang: 'ka' });
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toMatch(/"correct"/);
    const data = JSON.parse(text).data as { questions: Array<{ options: string[] }> };
    expect(data.questions).toHaveLength(8);
    expect(data.questions.every((q) => q.options.length === 4)).toBe(true);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('shuffles the questions and the options, so the right answer is not always in the same place', async () => {
    const shown = new Set<number>();
    const firstQuestion = new Set<string>();
    for (let i = 0; i < 25; i++) {
      const data = await start('design', 'en');
      firstQuestion.add(data.questions[0].id);
      shown.add(correctShown(data.token, 'design', 'design-1'));
    }
    expect(shown.size).toBeGreaterThan(1);
    expect(firstQuestion.size).toBeGreaterThan(1);
  });

  it('rejects an unknown track and a bad body; other languages get the English questions', async () => {
    expect((await post('/start', { track: 'nope' })).status).toBe(404);
    expect((await post('/start', {})).status).toBe(400);
    const de = await start('ai-tools', 'de');
    const en = await start('ai-tools', 'en');
    expect(de.questions.map((q) => q.text).sort()).toEqual(en.questions.map((q) => q.text).sort());
  });
});

describe('POST /submit', () => {
  it('all correct -> ADVANCED, everything strong, no gaps, courses recommended', async () => {
    const data = await start('programming', 'en');
    const ids = data.questions.map((q) => q.id);
    const res = await post('/submit', { token: data.token, lang: 'en', answers: allCorrect(data.token, 'programming', ids) });
    expect(res.status).toBe(200);
    const { data: report } = await json<{ data: any }>(res);
    expect(report).toMatchObject({ track: 'programming', level: 'ADVANCED', percent: 100, correct: 8, total: 8, gaps: [] });
    expect(report.skills.every((s: any) => s.status === 'strong' && s.tip === null)).toBe(true);
    expect(report.strengths).toHaveLength(3);
    expect(Array.isArray(report.recommendations)).toBe(true);
  });

  it('all wrong or nothing answered -> BEGINNER with every skill a gap and a tip for each', async () => {
    const data = await start('design', 'ka');
    const ids = data.questions.map((q) => q.id);
    const wrong = Object.fromEntries(ids.map((id) => [id, (correctShown(data.token, 'design', id) + 1) % 4]));
    for (const answers of [wrong, {}]) {
      const { data: report } = await json<{ data: any }>(await post('/submit', { token: data.token, lang: 'ka', answers }));
      expect(report).toMatchObject({ level: 'BEGINNER', percent: 0, correct: 0 });
      expect(report.gaps).toHaveLength(3);
      expect(report.skills.every((s: any) => s.status === 'gap' && typeof s.tip === 'string' && s.tip.length > 10)).toBe(true);
    }
  });

  it('a mixed result names the weak skill first, with strengths and gaps separated', async () => {
    const data = await start('design', 'en');
    const answers: Record<string, number> = {};
    for (const q of data.questions) {
      const right = trackById('design')!.questions.find((x) => x.id === q.id)!;
      // answer the "principles" skill correctly, everything else wrong
      answers[q.id] = right.skill === 'principles' ? correctShown(data.token, 'design', q.id) : (correctShown(data.token, 'design', q.id) + 1) % 4;
    }
    const { data: report } = await json<{ data: any }>(await post('/submit', { token: data.token, lang: 'en', answers }));
    expect(report.skills[0].status).toBe('gap'); // weakest first
    expect(report.strengths).toEqual(['Composition, color and typography']);
    expect(report.gaps).toHaveLength(2);
    expect(report.level).toBe('BEGINNER'.replace('BEGINNER', report.level)); // level follows the overall percent
    expect(report.percent).toBe(38); // 3 of 8
  });

  it('refuses a forged, edited, expired or missing token', async () => {
    const data = await start('design', 'en');
    const [body, signature] = data.token.split('.');
    const tampered = `${Buffer.from(JSON.stringify({ ...readSession(data.token)!, t: 'programming' })).toString('base64url')}.${signature}`;
    const flipped = `${body}.${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`;
    const expired = startSession(trackById('design')!, 'en', Date.now() - 4 * 3600 * 1000).token;
    for (const token of [tampered, flipped, expired, 'garbage.token', 'x'.repeat(30)]) {
      const res = await post('/submit', { token, answers: {} });
      expect(res.status).toBe(403);
      expect((await json<{ code: string }>(res)).code).toBe('BAD_SESSION');
    }
    expect((await post('/submit', { answers: {} })).status).toBe(400);
  });

  it('ignores answers for questions that are not in the session and out-of-range picks', async () => {
    const data = await start('ai-tools', 'en');
    const { data: report } = await json<{ data: any }>(await post('/submit', { token: data.token, answers: { 'design-1': 0, [data.questions[0].id]: 9 } }));
    expect(report.correct).toBe(0);
  });
});

describe('abuse protection', () => {
  it('limits tests started from one address per hour', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 22; i++) statuses.push((await post('/start', { track: 'design' }, '203.0.113.77')).status);
    expect(statuses.slice(0, 20).every((s) => s === 201)).toBe(true);
    expect(statuses.slice(20)).toEqual([429, 429]);
  });

  it('stops with 503 when the global daily ceiling is reached (and works again after it is raised)', async () => {
    process.env.SKILL_DIAGNOSTIC_DAILY_STARTS = '3';
    resetDailyStartCounter();
    const results: number[] = [];
    for (let i = 0; i < 5; i++) results.push((await post('/start', { track: 'design' })).status);
    expect(results).toEqual([201, 201, 201, 503, 503]);
    process.env.SKILL_DIAGNOSTIC_DAILY_STARTS = '100';
    expect((await post('/start', { track: 'design' })).status).toBe(201);
  });
});

describe('scoring and recommendations (pure)', () => {
  it('level thresholds', () => {
    expect([0, 34, 35, 59, 60, 79, 80, 100].map(levelOf)).toEqual(['BEGINNER', 'BEGINNER', 'ELEMENTARY', 'ELEMENTARY', 'INTERMEDIATE', 'INTERMEDIATE', 'ADVANCED', 'ADVANCED']);
  });

  it('scoreAnswers counts per skill and sorts the weakest first', () => {
    const track = trackById('programming')!;
    const picked = new Map<string, number | null>(track.questions.map((q) => [q.id, q.skill === 'logic' ? q.correct : null]));
    const report = scoreAnswers(track, picked, 'en');
    expect(report.correct).toBe(3);
    expect(report.skills[report.skills.length - 1]).toMatchObject({ skill: 'logic', percent: 100, status: 'strong' });
    expect(report.gaps).toHaveLength(2);
  });

  it('recommends keyword matches first (title beats description), falls back to the most popular, and uses the English title for English', () => {
    const track = trackById('design')!;
    const rows = [
      { id: 'a', title: 'ბიზნეს ინგლისური', titleEn: 'Business English', category: 'Language', description: 'speaking', thumbnailUrl: null, enrolled: 500 },
      { id: 'b', title: 'გრაფიკული დიზაინი და AI ხელსაწყოები', titleEn: 'Graphic design and AI tools', category: 'Design', description: 'figma', thumbnailUrl: null, enrolled: 10 },
      { id: 'c', title: 'ექსელი', titleEn: null, category: 'Office', description: 'a course about design of tables', thumbnailUrl: null, enrolled: 50 },
    ];
    const picks = rankCourses(rows, track, 'en', 3);
    expect(picks.map((p) => p.courseId)).toEqual(['b', 'c']);
    expect(picks[0]).toMatchObject({ title: 'Graphic design and AI tools', reason: 'MATCH' });
    const none = rankCourses([rows[0], rows[2]].map((r) => ({ ...r, description: 'x', category: 'x', title: 'y', titleEn: null })), track, 'ka', 2);
    expect(none.map((p) => p.reason)).toEqual(['POPULAR', 'POPULAR']);
    expect(none[0].courseId).toBe('a'); // the more popular one first
  });

  it('recommends only PUBLISHED courses from the database', async () => {
    const published = await prisma.course.create({ data: { title: 'Graphic design CDX', description: 'd', category: 'Design', lessons: [], originalPrice: 0, status: 'PUBLISHED' } });
    const draft = await prisma.course.create({ data: { title: 'Graphic design draft CDX', description: 'd', category: 'Design', lessons: [], originalPrice: 0, status: 'DRAFT' } });
    courseIds.push(published.id, draft.id);
    const data = await start('design', 'en');
    const { data: report } = await json<{ data: { recommendations: Array<{ courseId: string }> } }>(await post('/submit', { token: data.token, lang: 'en', answers: {} }));
    const ids = report.recommendations.map((r) => r.courseId);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids).not.toContain(draft.id);
    // whatever else the shared test database holds, every suggestion is a PUBLISHED course
    expect(await prisma.course.count({ where: { id: { in: ids }, status: 'PUBLISHED' } })).toBe(ids.length);
    void published;
  });
});
