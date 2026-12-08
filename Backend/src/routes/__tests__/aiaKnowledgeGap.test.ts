// Aia knowledge check, end to end: before a NEW personal course is shown, its goal is looked up in the
// platform knowledge base (cdc_knowledge_documents). No material -> the topic lands on the admin
// "resources to add" list; with AIA_REQUIRE_KNOWLEDGE=true the guest is told the base is still being
// filled and gets no modules. Covers the gate through POST /api/aia-demo/turn (model mocked at
// callTextModel; Zod, Prisma, the ledger and the routes are real), the admin list and its authz
// through /api/admin/knowledge/gaps, the "added" -> reopen rule and the fail-open rule.
import 'express-async-errors';
import express from 'express';
import { Server } from 'http';
import { AddressInfo } from 'net';
import jwt from 'jsonwebtoken';
import { prisma } from '../../lib/prisma';
import { JWT_SECRET } from '../../utils/env';
import { createUser } from '../../test/factories';
import aiaDemoRouter from '../aiaDemo';
import adminKnowledgeRouter from '../admin/adminKnowledge';
import { errorHandler } from '../../middleware/errorHandler';
import { callTextModel } from '../../services/ai/aiAgentService';
import { isAzureOpenAiConfigured } from '../../services/ai/azureOpenAiService';
import { clearKnowledgeIndex, findTopicCoverage, knowledgeGapMessage, recordKnowledgeGap, topicKey } from '../../services/aiaKnowledge';
import * as gapService from '../../services/aiaKnowledge/gapService';
import { MAX_OPEN_GAPS } from '../../services/aiaKnowledge/gapService';
import * as topicSearch from '../../services/aiaKnowledge/topicSearch';
import { DESIGN_FALLBACK, WHO_SCRIPT } from '../../services/aiaDemo/scripts';

jest.mock('../../services/ai/aiAgentService', () => ({ ...jest.requireActual('../../services/ai/aiAgentService'), callTextModel: jest.fn(), isAiAgentConfigured: () => true }));
jest.mock('../../services/ai/azureOpenAiService', () => ({ ...jest.requireActual('../../services/ai/azureOpenAiService'), isAzureOpenAiConfigured: jest.fn(() => true) }));
const ai = jest.mocked(callTextModel);
const azureConfigured = jest.mocked(isAzureOpenAiConfigured);

const SWITCH = 'AIA_REQUIRE_KNOWLEDGE';
const ORIGINAL_SWITCH = process.env[SWITCH];
const users: string[] = [];
let server: Server;
let base: string;
let n = 0;

beforeAll(async () => {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/aia-demo', aiaDemoRouter);
  app.use('/api/admin/knowledge', adminKnowledgeRouter);
  app.use(errorHandler);
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

// A clean slate for the two tables this feature reads and writes (the test database only).
beforeEach(async () => {
  await prisma.aiaKnowledgeGap.deleteMany({});
  await prisma.cdcKnowledgeDocument.deleteMany({});
  clearKnowledgeIndex();
  delete process.env[SWITCH];
});

afterEach(() => {
  ai.mockReset();
  azureConfigured.mockReturnValue(true);
  jest.restoreAllMocks();
  if (ORIGINAL_SWITCH === undefined) delete process.env[SWITCH];
  else process.env[SWITCH] = ORIGINAL_SWITCH;
});

afterAll(async () => {
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.aiaKnowledgeGap.deleteMany({});
  await prisma.cdcKnowledgeDocument.deleteMany({});
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

async function admin() {
  const u = await createUser({ role: 'Student', adminRole: 'MANAGER' });
  users.push(u.id);
  return u;
}
type User = Awaited<ReturnType<typeof admin>>;
const tokenFor = (user: User) => jwt.sign({ userId: user.id, role: user.role, email: user.email }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
async function call(user: User | null, method: string, path: string, body?: unknown) {
  const token = user ? tokenFor(user) : null;
  return fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `198.18.41.${++n % 250}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const turn = (user: User | null, body: unknown) => call(user, 'POST', '/api/aia-demo/turn', body);

interface TurnBody {
  data: {
    say: string;
    canvas: { modules: unknown[]; plan: unknown; profile: { goal: string | null } | null; diagnostic: Array<{ topic: string }> };
    language: string;
    fallback: boolean;
    scripted: boolean;
    knowledgeGap: boolean;
  };
}

const MODULE = { title: 'Figma: AI ფუნქციები', minutes: 40, resource: { kind: 'video', title: 'სწრაფი დაწყება' }, toolKey: 'figma', practice: 'გააკეთეთ ბანერი.' };
const GOAL = 'გრაფიკული დიზაინი';
const COURSE = {
  diagnostic: [{ topic: 'Adobe Photoshop', status: 'confirmed', note: 'დადასტურებულია' }],
  profile: { goal: GOAL, adjacentTool: 'Figma', daysPerWeek: 3, minutesPerSession: 40 },
  modules: [MODULE],
  showFinale: false,
};
const modelReturnsCourse = (canvas: Record<string, unknown> = COURSE) =>
  ai.mockImplementation(async (_prompt, _t, _i, options) => {
    options?.onUsage?.({ promptTokens: 1000, completionTokens: 300 });
    return JSON.stringify({ say: 'კარგი, დავიწყოთ.', canvas });
  });

// Two passages that mention both key words of GOAL (in other word forms): the base then "covers" it.
async function fillBase(source = 'gap-test-design.md') {
  const texts = ['გრაფიკული დიზაინის საფუძვლები: ფენები და ნიღბები.', 'დიზაინერი მუშაობს გრაფიკული ელემენტებით და დიზაინის პრინციპებით.'];
  await prisma.cdcKnowledgeDocument.createMany({ data: texts.map((content, i) => ({ sourceFilename: source, chunkIndex: i, totalChunks: texts.length, content })) });
  clearKnowledgeIndex();
}
const gaps = () => prisma.aiaKnowledgeGap.findMany({ orderBy: { createdAt: 'asc' } });
// The student's open saved plan (what the server trusts to tell a follow-up from a new request).
const savePlan = (user: { id: string }, goal: string) => prisma.aiaLearningPlan.create({ data: { userId: user.id, teachingLanguage: 'ka', goal, status: 'ACTIVE' } });

describe('the check while blocking is off (default)', () => {
  it('shows the course AND records the topic when the base has nothing on it', async () => {
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'მინდა გრაფიკული დიზაინი' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
    const rows = await gaps();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ topic: GOAL, language: 'ka', requestCount: 1, blockedCount: 0, matchedPassages: 0, status: 'OPEN', moduleHints: [MODULE.title] });
  });

  it('counts real requests: a course the student has SAVED on the topic is a follow-up (not counted again), anything else is a new request', async () => {
    const user = await admin();
    modelReturnsCourse();
    await turn(user, { message: 'მინდა გრაფიკული დიზაინი' });
    expect((await gaps())[0].requestCount).toBe(1);
    await savePlan(user, GOAL);
    await turn(user, { message: 'კიდევ ერთი კითხვა' }); // the same course again: a follow-up
    expect((await gaps())[0].requestCount).toBe(1);
    await prisma.aiaLearningPlan.deleteMany({ where: { userId: user.id } });
    await turn(user, { message: 'თავიდან დავიწყოთ' });
    expect((await gaps())[0].requestCount).toBe(2);
  });

  it('a saved course on ANOTHER topic does not make a request a follow-up', async () => {
    const user = await admin();
    await savePlan(user, 'პითონი');
    modelReturnsCourse();
    await turn(user, { message: 'მინდა გრაფიკული დიზაინი' });
    expect(await gaps()).toMatchObject([{ topic: GOAL, requestCount: 1 }]);
  });

  it('keeps the e-mail addresses and phone numbers a guest typed out of the table', async () => {
    const user = await admin();
    modelReturnsCourse({ ...COURSE, profile: { ...COURSE.profile, goal: 'გრაფიკული დიზაინი nino@example.ge +995 555 12 34 56' }, modules: [{ ...MODULE, title: 'კურსი ნინოსთვის: nino@example.ge' }] });
    await turn(user, { message: 'x' });
    const [row] = await gaps();
    expect(row.topic).toBe('გრაფიკული დიზაინი');
    expect(row.moduleHints).toEqual(['კურსი ნინოსთვის:']);
    expect(row.topicKey).not.toMatch(/nino|example/);
  });

  it('files one row for the same topic in another word order', async () => {
    const user = await admin();
    modelReturnsCourse();
    await turn(user, { message: 'a' });
    modelReturnsCourse({ ...COURSE, profile: { ...COURSE.profile, goal: 'დიზაინი გრაფიკული' } });
    await turn(user, { message: 'b' });
    const rows = await gaps();
    expect(rows).toHaveLength(1);
    expect(rows[0].requestCount).toBe(2);
  });

  it('does nothing for a turn with no course yet, and for the scripted Georgian stage buttons', async () => {
    const user = await admin();
    modelReturnsCourse({ diagnostic: [], profile: null, modules: [], showFinale: false });
    const talk = (await (await turn(user, { message: 'გამარჯობა' })).json()) as TurnBody;
    expect(talk.data.knowledgeGap).toBe(false);
    const who = (await (await turn(user, { scene: 'who' })).json()) as TurnBody;
    expect(who.data).toMatchObject({ say: WHO_SCRIPT, scripted: true, knowledgeGap: false });
    expect(await gaps()).toHaveLength(0);
  });

  it('a covered topic is neither blocked nor recorded', async () => {
    const user = await admin();
    await fillBase();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'მინდა გრაფიკული დიზაინი' })).json()) as TurnBody;
    expect(res.data.canvas.modules).toHaveLength(1);
    expect(await gaps()).toHaveLength(0);
  });

  it('puts a topic that was marked "added" back on the list when it is asked again without material', async () => {
    const user = await admin();
    modelReturnsCourse();
    await turn(user, { message: 'a' });
    const [row] = await gaps();
    // Just marked: another server instance may still hold the passages from before the upload, so it stays "added" for a minute.
    await prisma.aiaKnowledgeGap.update({ where: { id: row.id }, data: { status: 'ADDED', resolvedAt: new Date(), resolvedById: user.id } });
    await turn(user, { message: 'b' });
    expect((await gaps())[0]).toMatchObject({ status: 'ADDED', requestCount: 2 });
    // Marked long ago and still refused: the material did not help, the topic is back on the list.
    await prisma.aiaKnowledgeGap.update({ where: { id: row.id }, data: { resolvedAt: new Date(Date.now() - 5 * 60_000) } });
    await turn(user, { message: 'c' });
    expect((await gaps())[0]).toMatchObject({ status: 'OPEN', resolvedAt: null, resolvedById: null, requestCount: 3 });
  });

  it('takes the topic from the first module title that names a subject when the goal is only filler ("new course")', async () => {
    const user = await admin();
    modelReturnsCourse({ ...COURSE, profile: { ...COURSE.profile, goal: 'ახალი კურსი' } });
    await turn(user, { message: 'x' });
    expect(await gaps()).toMatchObject([{ topic: MODULE.title, requestCount: 1 }]);
  });

  it('a passage saved in decomposed / ligature form still matches the topic', async () => {
    const user = await admin();
    await prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: 'gap-test-nfkc.md', chunkIndex: 0, totalChunks: 1, content: 'Personal ﬁnance (ﬁnance) for beginners.' } });
    clearKnowledgeIndex();
    modelReturnsCourse({ ...COURSE, profile: { ...COURSE.profile, goal: 'Personal finance' }, modules: [{ ...MODULE, title: 'Budgeting' }] });
    await turn(user, { message: 'I want personal finance', language: 'en' });
    expect(await gaps()).toHaveLength(0);
  });
});

describe('the check while blocking is on (AIA_REQUIRE_KNOWLEDGE=true)', () => {
  beforeEach(() => {
    process.env[SWITCH] = 'true';
  });

  it('tells the guest the base is being filled, shows no modules, keeps the rest, and still records the topic', async () => {
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'მინდა გრაფიკული დიზაინი' })).json()) as TurnBody;
    expect(res.data).toMatchObject({ knowledgeGap: true, say: knowledgeGapMessage('ka'), language: 'ka', scripted: false });
    expect(res.data.canvas.modules).toEqual([]);
    expect(res.data.canvas.plan).toBeNull();
    expect(res.data.canvas.profile?.goal).toBe(GOAL);
    expect(res.data.canvas.diagnostic.map((d) => d.topic)).toEqual(['Adobe Photoshop']);
    expect(await gaps()).toMatchObject([{ topic: GOAL, requestCount: 1, blockedCount: 1 }]);
  });

  it('speaks the teaching language of the request', async () => {
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'I want graphic design', language: 'en' })).json()) as TurnBody;
    expect(res.data).toMatchObject({ knowledgeGap: true, say: knowledgeGapMessage('en'), language: 'en' });
    expect(knowledgeGapMessage('en')).toMatch(/knowledge base/i);
  });

  it('also covers the prepared design scenario (the model is down), in Georgian', async () => {
    const user = await admin();
    ai.mockRejectedValue(new Error('provider down'));
    const res = (await (await turn(user, { scene: 'design' })).json()) as TurnBody;
    expect(res.data).toMatchObject({ knowledgeGap: true, fallback: true, language: 'ka', say: knowledgeGapMessage('ka') });
    expect(res.data.canvas.modules).toEqual([]);
    expect(DESIGN_FALLBACK.canvas.modules.length).toBeGreaterThan(0); // the prepared scenario itself still has its course
    expect(await gaps()).toHaveLength(1);
  });

  it('lets a covered topic through', async () => {
    const user = await admin();
    await fillBase();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'მინდა გრაფიკული დიზაინი' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
  });

  it('one passage on the topic is enough: a short document is a single passage', async () => {
    const user = await admin();
    await prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: 'gap-test-one.md', chunkIndex: 0, totalChunks: 1, content: 'გრაფიკული დიზაინი AI-ით: ერთი მოკლე დოკუმენტი.' } });
    clearKnowledgeIndex();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'მინდა გრაფიკული დიზაინი' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
    expect(await gaps()).toHaveLength(0);
  });

  it('a passage that has only some of the topic\'s words is not material on it', async () => {
    const user = await admin();
    await prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: 'gap-test-part.md', chunkIndex: 0, totalChunks: 1, content: 'გრაფიკული ტაბლოები და სხვა თემები, ფერთა ჰარმონია.' } });
    clearKnowledgeIndex();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'მინდა გრაფიკული დიზაინი' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(true);
    expect((await gaps())[0].matchedPassages).toBe(0);
  });

  it('a canvas the browser sends back cannot talk the server out of the check (a forged "same course")', async () => {
    const user = await admin();
    modelReturnsCourse();
    const forged = { ...COURSE, modules: [MODULE] }; // looks like the course the guest already had
    const res = (await (await turn(user, { message: 'x', canvas: forged })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(true);
    expect(res.data.canvas.modules).toEqual([]);
    expect(await gaps()).toMatchObject([{ blockedCount: 1 }]);
  });

  it('never takes away a course the student already has saved on the topic (a follow-up), even though the base has nothing', async () => {
    const user = await admin();
    await savePlan(user, GOAL);
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'კიდევ ერთი კითხვა' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
    expect(await gaps()).toMatchObject([{ requestCount: 1, blockedCount: 0 }]); // seen, not counted as a new request, not refused
  });

  it('a goal the model reworded ("... AI-ით") is still the saved course, not a new request', async () => {
    const user = await admin();
    await savePlan(user, GOAL);
    modelReturnsCourse({ ...COURSE, profile: { ...COURSE.profile, goal: 'გრაფიკული დიზაინი AI-ით' } });
    const res = (await (await turn(user, { message: 'კიდევ ერთი კითხვა' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
  });

  it('lets the course through when the topic could not be recorded: it must not say "passed to the team" then', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(gapService, 'recordKnowledgeGap').mockRejectedValueOnce(new Error('write failed'));
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'x' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
  });

  it('lets the course through when the topic list is full and the topic is new', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await prisma.aiaKnowledgeGap.createMany({ data: Array.from({ length: MAX_OPEN_GAPS }, (_, i) => ({ topicKey: `seed${i}`, topic: `seed ${i}`, language: 'ka' })) });
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'x' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(await prisma.aiaKnowledgeGap.count()).toBe(MAX_OPEN_GAPS);
  });

  it('never touches the scripted Georgian stage buttons', async () => {
    const user = await admin();
    const who = (await (await turn(user, { scene: 'who' })).json()) as TurnBody;
    expect(who.data).toMatchObject({ say: WHO_SCRIPT, knowledgeGap: false });
    expect(ai).not.toHaveBeenCalled();
  });
});

describe('failures never block Aia', () => {
  it('lets the course through when the knowledge lookup itself fails (even with blocking on)', async () => {
    process.env[SWITCH] = 'true';
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(topicSearch, 'findTopicCoverage').mockRejectedValueOnce(new Error('db down'));
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'x' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
  });

  it('shows the course when only the recording fails (blocking off)', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(gapService, 'recordKnowledgeGap').mockRejectedValueOnce(new Error('write failed'));
    const user = await admin();
    modelReturnsCourse();
    const res = (await (await turn(user, { message: 'x' })).json()) as TurnBody;
    expect(res.data.knowledgeGap).toBe(false);
    expect(res.data.canvas.modules).toHaveLength(1);
  });
});

describe('the topic list and the passage cache are bounded', () => {
  it('stops adding NEW topics at the cap, but keeps counting the ones it knows', async () => {
    const rows = Array.from({ length: MAX_OPEN_GAPS }, (_, i) => ({ topicKey: `seed${i}`, topic: `seed ${i}`, language: 'ka' }));
    await prisma.aiaKnowledgeGap.createMany({ data: rows });
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const report = { language: 'ka', moduleTitles: [], blocked: false, passages: 0, countRequest: true };
    expect(await recordKnowledgeGap({ ...report, topic: 'სრულიად ახალი თემა' })).toBe(false);
    expect(await prisma.aiaKnowledgeGap.count()).toBe(MAX_OPEN_GAPS); // not added
    await prisma.aiaKnowledgeGap.updateMany({ where: { topicKey: 'seed0' }, data: { topicKey: topicKey('ცნობილი თემა'), topic: 'ცნობილი თემა' } });
    expect(await recordKnowledgeGap({ ...report, topic: 'ცნობილი თემა' })).toBe(true);
    expect((await prisma.aiaKnowledgeGap.findUnique({ where: { topicKey: topicKey('ცნობილი თემა') } }))?.requestCount).toBe(2);
  });

  it('many checks on a cold cache share ONE load of the knowledge base', async () => {
    await fillBase();
    const load = jest.spyOn(prisma.cdcKnowledgeDocument, 'findMany');
    const results = await Promise.all(Array.from({ length: 25 }, () => findTopicCoverage(GOAL)));
    expect(results.every((r) => r.covered)).toBe(true);
    expect(load).toHaveBeenCalledTimes(1);
    await findTopicCoverage(GOAL); // warm now
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a load that was running when a document was uploaded cannot put the old passages back', async () => {
    const slow = findTopicCoverage(GOAL); // starts a load of the (empty) base
    await prisma.cdcKnowledgeDocument.create({ data: { sourceFilename: 'gap-test-late.md', chunkIndex: 0, totalChunks: 1, content: 'გრაფიკული დიზაინი.' } });
    clearKnowledgeIndex(); // what the upload route does
    await slow;
    expect((await findTopicCoverage(GOAL)).covered).toBe(true);
  });
});

describe('admin list: GET and PATCH /api/admin/knowledge/gaps', () => {
  const record = (topic: string, over: Partial<Parameters<typeof recordKnowledgeGap>[0]> = {}) =>
    recordKnowledgeGap({ topic, language: 'ka', moduleTitles: ['მოდული 1', 'მოდული 2'], blocked: false, passages: 0, countRequest: true, ...over });

  it('needs login and the admin tier', async () => {
    const student = await createUser({ role: 'Student' });
    users.push(student.id);
    const gap = await (async () => {
      await record(GOAL);
      return (await gaps())[0];
    })();
    for (const [method, path, body] of [
      ['GET', '/api/admin/knowledge/gaps', undefined],
      ['PATCH', `/api/admin/knowledge/gaps/${gap.id}`, { status: 'ADDED' }],
    ] as const) {
      expect((await call(null, method, path, body)).status).toBe(401);
      expect((await call(student, method, path, body)).status).toBe(403);
    }
    expect((await gaps())[0].status).toBe('OPEN');
  });

  it('lists the open topics first (most asked first), with the module hints and the blocking state', async () => {
    const user = await admin();
    await record('პითონი');
    await record('გრაფიკული დიზაინი');
    await record('გრაფიკული დიზაინი');
    await record('ვიდეო მონტაჟი');
    await prisma.aiaKnowledgeGap.updateMany({ where: { topic: 'ვიდეო მონტაჟი' }, data: { status: 'DISMISSED' } });
    const list = async (query = '') => ((await (await call(user, 'GET', `/api/admin/knowledge/gaps${query}`)).json()) as { data: { items: Array<{ topic: string; requestCount: number; moduleHints: string[]; status: string; coveredNow: boolean }>; openCount: number; blocking: boolean } }).data;

    const open = await list();
    expect(open.items.map((i) => i.topic)).toEqual(['გრაფიკული დიზაინი', 'პითონი']);
    expect(open.items[0]).toMatchObject({ requestCount: 2, moduleHints: ['მოდული 1', 'მოდული 2'], status: 'OPEN', coveredNow: false });
    expect(open).toMatchObject({ openCount: 2, blocking: false });
    expect((await list('?status=DISMISSED')).items.map((i) => i.topic)).toEqual(['ვიდეო მონტაჟი']);
    expect((await list('?status=ALL')).items).toHaveLength(3);

    process.env[SWITCH] = 'true';
    expect((await list()).blocking).toBe(true);
    expect((await call(user, 'GET', '/api/admin/knowledge/gaps?status=NOPE')).status).toBe(400);
  });

  it('says when the base covers an open topic now, so the admin can see that an upload helped', async () => {
    const user = await admin();
    await record(GOAL);
    const before = (await (await call(user, 'GET', '/api/admin/knowledge/gaps')).json()) as { data: { items: Array<{ coveredNow: boolean; passagesNow: number }> } };
    expect(before.data.items[0]).toMatchObject({ coveredNow: false, passagesNow: 0 });
    await fillBase();
    const after = (await (await call(user, 'GET', '/api/admin/knowledge/gaps')).json()) as { data: { items: Array<{ coveredNow: boolean; passagesNow: number }> } };
    expect(after.data.items[0]).toMatchObject({ coveredNow: true, passagesNow: 2 });
  });

  it('marks a topic added / dismissed / open again, remembers who and when, and writes an audit entry', async () => {
    const user = await admin();
    await record(GOAL);
    const [gap] = await gaps();
    const patch = (body: unknown, id = gap.id) => call(user, 'PATCH', `/api/admin/knowledge/gaps/${id}`, body);

    const added = await patch({ status: 'ADDED', note: '  ატვირთულია სახელმძღვანელო  ' });
    expect(added.status).toBe(200);
    expect(await prisma.aiaKnowledgeGap.findUnique({ where: { id: gap.id } })).toMatchObject({ status: 'ADDED', resolvedById: user.id, note: 'ატვირთულია სახელმძღვანელო' });
    expect((await prisma.aiaKnowledgeGap.findUnique({ where: { id: gap.id } }))?.resolvedAt).not.toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { action: 'aia-knowledge-gap.update', targetId: gap.id } });
    expect(audit).toMatchObject({ targetType: 'AiaKnowledgeGap', performedById: user.id });

    expect((await patch({ status: 'DISMISSED' })).status).toBe(200);
    expect((await patch({ status: 'OPEN' })).status).toBe(200);
    expect(await prisma.aiaKnowledgeGap.findUnique({ where: { id: gap.id } })).toMatchObject({ status: 'OPEN', resolvedAt: null, resolvedById: null });

    expect((await patch({ status: 'DONE' })).status).toBe(400);
    expect((await patch({ status: 'ADDED', note: 'x'.repeat(301) })).status).toBe(400);
    expect((await patch({ status: 'ADDED' }, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });

  it('uploading a document through the admin route is seen by the check at once (no stale cache)', async () => {
    const user = await admin();
    expect((await findTopicCoverage(GOAL)).covered).toBe(false); // warms the cache with an empty base
    const form = new FormData();
    form.append('file', new Blob(['გრაფიკული დიზაინის საფუძვლები.\n\nდიზაინერი და გრაფიკული ელემენტები.'], { type: 'text/markdown' }), 'gap-test-upload.md');
    const res = await fetch(`${base}/api/admin/knowledge/upload`, { method: 'POST', headers: { Authorization: `Bearer ${tokenFor(user)}`, 'X-Forwarded-For': `198.18.42.${++n % 250}` }, body: form });
    expect(res.status).toBe(201);
    expect((await findTopicCoverage(GOAL)).covered).toBe(true);
  });

  it('deleting a document is seen by the check at once (no stale cache)', async () => {
    const user = await admin();
    await fillBase('gap-test-del.md');
    expect((await findTopicCoverage(GOAL)).covered).toBe(true);
    // Only a document in the trash can be deleted for good (services/knowledgeBase/lifecycle.ts).
    expect((await call(user, 'DELETE', '/api/admin/knowledge/sources/gap-test-del.md')).status).toBe(409);
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: 'gap-test-del.md' }, data: { status: 'ARCHIVED' } });
    const res = await call(user, 'DELETE', '/api/admin/knowledge/sources/gap-test-del.md');
    expect(res.status).toBe(204);
    expect((await findTopicCoverage(GOAL)).covered).toBe(false);
  });
});
