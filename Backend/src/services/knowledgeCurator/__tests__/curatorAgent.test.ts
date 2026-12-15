// Knowledge curator agent, on the real database with the network, the model and the search provider injected:
// what it writes (a DRAFT with KNOWLEDGE_AGENT_AUTONOMY=false; a VERIFIED entry only for registry-only sources otherwise; public-safe, links only from pages it really fetched), what it refuses (invented links,
// copied text, login walls, unusable pages, duplicates) and its limits (pages, time, topic words, AI configured).
import { prisma } from '../../../lib/prisma';
import { KnowledgeLibraryError } from '../../knowledgeBase/errors';
import { CuratorFetchError, FetchedPage } from '../curatorFetch';
import { CuratorDeps, curateTopic } from '../curatorAgent';
import { SearchProvider } from '../searchProviders';

const PYTHON_TEXT = 'Python is a general purpose programming language with a clear syntax. '.repeat(12);
const page = (url: string, text = PYTHON_TEXT): FetchedPage => ({ requestedUrl: url, finalUrl: url, status: 200, contentType: 'text/html', bytes: text.length, text });
const note = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    usable: true, reason: null, title: 'Python', whatItIs: 'პროგრამირების ენა მკაფიო სინტაქსით, დამწყებთათვის განკუთვნილი.', usedFor: 'გამოიყენება ავტომატიზაციისთვის, მონაცემთა დამუშავებისა და ვებისთვის.',
    mainTopics: ['ცვლადები და ტიპები', 'ციკლები და პირობები', 'ფუნქციები'], keywordsKa: ['პითონი', 'პროგრამირება'], keywordsEn: ['python', 'programming'], folderSlug: 'programming-web', ...over,
  });

const createdFiles: string[] = [];
// Most cases pin the strict mode (the agent only drafts); 'safe auto-verify' below switches the shortcut on.
const autonomyBefore = process.env.KNOWLEDGE_AGENT_AUTONOMY;
beforeEach(async () => {
  process.env.KNOWLEDGE_AGENT_AUTONOMY = 'false';
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: 'curator--' } } });
  await prisma.aiaKnowledgeGap.deleteMany({ where: { topicKey: { startsWith: 'curtest' } } });
});
afterAll(async () => {
  if (autonomyBefore === undefined) delete process.env.KNOWLEDGE_AGENT_AUTONOMY;
  else process.env.KNOWLEDGE_AGENT_AUTONOMY = autonomyBefore;
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: 'curator--' } } });
  await prisma.aiaKnowledgeGap.deleteMany({ where: { topicKey: { startsWith: 'curtest' } } });
  await prisma.$disconnect();
  void createdFiles;
});

function deps(over: Partial<CuratorDeps> & { model?: jest.Mock; fetcher?: jest.Mock } = {}) {
  const fetcher = over.fetcher ?? jest.fn(async (url: string) => page(url));
  const model = over.model ?? jest.fn(async () => note());
  const d: CuratorDeps = { fetchPage: fetcher, askModel: model, search: null, aiConfigured: () => true, ...over };
  return { d, fetcher, model };
}
const rowOf = (file: string) => prisma.cdcKnowledgeDocument.findFirst({ where: { sourceFilename: file } });

describe('what the agent writes', () => {
  it('drafts one entry per source group: DRAFT, PUBLIC, CURATOR_AGENT, links from the pages it fetched, never published', async () => {
    const { d, fetcher, model } = deps();
    const result = await curateTopic({ topic: 'Python programming' }, d);
    expect(result.created.map((c) => c.sourceFilename)).toContain('curator--python.md');
    const row = await rowOf('curator--python.md');
    expect(row).toMatchObject({
      status: 'DRAFT', visibility: 'PUBLIC', createdBy: 'CURATOR_AGENT', resourceType: 'OFFICIAL_INSTALL', toolKey: 'python', title: 'Python',
      sourceUrl: 'https://docs.python.org/3/tutorial/index.html', officialInstallUrl: 'https://www.python.org/downloads/', sourceDomain: 'docs.python.org',
    });
    expect(row?.verifiedAt).not.toBeNull();
    expect(row?.freshnessCheckedAt).toEqual(row?.verifiedAt);
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: { startsWith: 'curator--' }, status: 'PUBLISHED' } })).toBe(0);
    // the note itself: structured, short, Georgian + English keywords, and no web address anywhere in it
    expect(row?.content).toMatch(/^# Python/);
    expect(row?.content).toContain('## ძირითადი მიმართულებები');
    expect(row?.content).toContain('English: python, programming');
    expect(row?.content).not.toMatch(/https?:\/\/|www\./);
    // the model saw the downloaded text, fenced as data
    const prompt = String(model.mock.calls[0][0]);
    expect(prompt).toContain('<source id="1" type="OFFICIAL_INSTALL">');
    expect(prompt).toContain('Python is a general purpose programming language');
    expect(fetcher.mock.calls.every(([url]) => url.startsWith('https://'))).toBe(true);
  });

  it('puts the draft in the folder of its registry entry and links it to the gap that asked for it', async () => {
    const gap = await prisma.aiaKnowledgeGap.create({ data: { topicKey: 'curtest python', topic: 'Python', language: 'ka' } });
    const { d } = deps();
    await curateTopic({ topic: 'Python', gapId: gap.id }, d);
    const row = await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: 'curator--python.md' }, include: { folder: true } });
    expect(row.folder?.slug).toBe('programming-web');
    expect(row.sourceGapId).toBe(gap.id);
    // an unknown gap id is ignored, not stored
    await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: 'curator--python.md' } });
    await curateTopic({ topic: 'Python', gapId: '00000000-0000-4000-8000-000000000000' }, d);
    expect((await rowOf('curator--python.md'))?.sourceGapId).toBeNull();
  });

  it('the model cannot choose the status, the visibility or the links: whatever it returns, only fetched pages and fixed values are stored', async () => {
    const { d } = deps({ model: jest.fn(async () => note({ status: 'PUBLISHED', visibility: 'INTERNAL', sourceUrl: 'https://evil.example/x', officialInstallUrl: 'https://evil.example/setup.exe', createdBy: 'ADMIN' })) });
    await curateTopic({ topic: 'Python' }, d);
    const row = await rowOf('curator--python.md');
    expect(row).toMatchObject({ status: 'DRAFT', visibility: 'PUBLIC', createdBy: 'CURATOR_AGENT' });
    expect(row?.sourceUrl).toMatch(/^https:\/\/(docs\.python\.org|www\.python\.org)\//);
    expect(row?.officialInstallUrl).toBe('https://www.python.org/downloads/');
    expect(JSON.stringify(row)).not.toContain('evil.example');
  });
});

describe('what the agent refuses', () => {
  it('a note with a web address or a price is sent back once with the reason, and kept only if the correction works', async () => {
    const model = jest.fn()
      .mockResolvedValueOnce(note({ usedFor: 'Download it at python.org/downloads, only 5 USD.' }))
      .mockResolvedValueOnce(note());
    const { d } = deps({ model });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(model).toHaveBeenCalledTimes(2);
    expect(String(model.mock.calls[1][0])).toMatch(/Your previous answer was rejected: .*address/);
    expect(result.created).toHaveLength(1);
  });

  it('refuses a note that stays dirty after the correction; nothing is written', async () => {
    const model = jest.fn(async () => note({ whatItIs: 'See https://www.python.org/ for everything.' }));
    const { d } = deps({ model });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(model).toHaveBeenCalledTimes(2);
    expect(result.created).toEqual([]);
    expect(result.skipped.some((s) => /did not pass the checks/.test(s.reason))).toBe(true);
    expect(await rowOf('curator--python.md')).toBeNull();
  });

  it('refuses text copied from the page (copyright), then accepts a paraphrase', async () => {
    const copied = note({ whatItIs: 'Python is a general purpose programming language with a clear syntax. Python is a general purpose programming language with a clear syntax.' });
    const model = jest.fn().mockResolvedValueOnce(copied).mockResolvedValueOnce(note());
    const { d } = deps({ model });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(String(model.mock.calls[1][0])).toMatch(/consecutive words/);
    expect(result.created).toHaveLength(1);
    expect((await rowOf('curator--python.md'))?.content).not.toContain('general purpose programming language with a clear syntax');
  });

  it('respects the model saying the sources are unusable (a paywall, an installer of unclear origin, not about the topic)', async () => {
    const { d } = deps({ model: jest.fn(async () => JSON.stringify({ usable: false, reason: 'The page is a login wall.' })) });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(result.created).toEqual([]);
    expect(result.skipped[0].reason).toContain('login wall');
  });

  it('pages that need a login, are blocked or are not text are reported and never reach the model', async () => {
    const fetcher = jest.fn(async (url: string) => {
      throw new CuratorFetchError(url.includes('docs.') ? 'LOGIN_WALL' : 'BAD_CONTENT_TYPE', 'blocked', 403);
    });
    const { d, model } = deps({ fetcher });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(result.created).toEqual([]);
    expect(result.failed.length).toBeGreaterThanOrEqual(2);
    expect(result.failed.map((f) => f.reason).join()).toMatch(/LOGIN_WALL|BAD_CONTENT_TYPE/);
    expect(model).not.toHaveBeenCalled();
  });

  it('very short pages (an empty shell) are not enough to write from', async () => {
    const { d, model } = deps({ fetcher: jest.fn(async (url: string) => page(url, 'Loading...')) });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(result.created).toEqual([]);
    expect(model).not.toHaveBeenCalled();
  });

  it('does not duplicate: an existing entry (any status) or an already known source URL is skipped', async () => {
    const { d } = deps();
    await curateTopic({ topic: 'Python' }, d);
    const second = await curateTopic({ topic: 'Python' }, d);
    expect(second.created).toEqual([]);
    expect(second.skipped.some((s) => /Already in the library/.test(s.reason))).toBe(true);
    // the same URLs under another file name are skipped one by one
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: 'curator--python.md' }, data: { sourceFilename: 'renamed-by-admin.md' } });
    const third = await curateTopic({ topic: 'Python' }, d);
    expect(third.created).toEqual([]);
    expect(third.skipped.some((s) => /already in the library/i.test(s.reason))).toBe(true);
    await prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: 'renamed-by-admin.md' } });
  });
});

describe('limits', () => {
  it('fetches at most maxPages pages and says what it skipped', async () => {
    const { d, fetcher } = deps({ maxPages: 2 });
    const result = await curateTopic({ topic: 'graphic design' }, d); // several registry entries fit, each with two seeds
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.pagesFetched).toBe(2);
    expect(result.skipped.some((s) => /page limit/.test(s.reason))).toBe(true);
  });

  it('never goes past the hard page limit, whatever is asked', async () => {
    const { d, fetcher } = deps({ maxPages: 500 });
    const result = await curateTopic({ topic: 'graphic design programming python video' }, d);
    expect(fetcher.mock.calls.length).toBeLessThanOrEqual(8);
    expect(result.maxPages).toBe(8);
  });

  it('later runs for a broad topic move on to entries that are not in the library yet (they do not keep re-picking the same three)', async () => {
    const { d } = deps({ maxPages: 8 });
    const first = await curateTopic({ topic: 'graphic design' }, d);
    const second = await curateTopic({ topic: 'graphic design' }, d);
    const firstFiles = first.created.map((item) => item.sourceFilename);
    expect(firstFiles.length).toBeGreaterThan(0);
    expect(second.created.length).toBeGreaterThan(0);
    expect(second.created.every((item) => !firstFiles.includes(item.sourceFilename))).toBe(true);
  });

  it('starts no fetch and no model call once the run deadline has passed, also inside a group', async () => {
    const fetcher = jest.fn(async (url: string) => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return page(url);
    });
    const { d, model } = deps({ fetcher, deadlineMs: 30 });
    const result = await curateTopic({ topic: 'Figma' }, d);
    expect(fetcher).toHaveBeenCalledTimes(1); // the second seed of the group was not started
    expect(model).not.toHaveBeenCalled();
    expect(result.created).toEqual([]);
    expect(result.skipped.some((s) => /time limit/.test(s.reason))).toBe(true);
  });

  it('stops when the time limit of the run is reached', async () => {
    const { d, fetcher } = deps({ deadlineMs: -1 });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.skipped.every((s) => /time limit/.test(s.reason))).toBe(true);
  });

  it('refuses to run without Azure OpenAI, and for a topic with no searchable word', async () => {
    const { d, fetcher } = deps({ aiConfigured: () => false });
    await expect(curateTopic({ topic: 'Python' }, d)).rejects.toMatchObject({ code: 'AI_NOT_CONFIGURED', status: 501 });
    await expect(curateTopic({ topic: 'მინდა ვისწავლო' }, deps().d)).rejects.toBeInstanceOf(KnowledgeLibraryError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('says so when no official source fits the topic', async () => {
    const { d, fetcher } = deps();
    const result = await curateTopic({ topic: 'medieval cooking recipes' }, d);
    expect(result.created).toEqual([]);
    expect(result.skipped[0].reason).toMatch(/No official source/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('search layer (Layer B)', () => {
  const provider = (results: Array<{ url: string; title: string }>): SearchProvider => ({ name: 'brave', search: jest.fn(async () => results) });

  it('is asked only when configured and its results are filtered against the allow-list again before any fetch', async () => {
    const search = provider([
      { url: 'https://evil.example/python-guide', title: 'Evil' },
      { url: 'http://docs.python.org/insecure', title: 'Plain http' },
      { url: 'https://www.krita.org/en/', title: 'Krita' },
    ]);
    const { d, fetcher } = deps({ search });
    const result = await curateTopic({ topic: 'Krita digital painting' }, d);
    expect(result.usedSearch).toBe(true);
    const fetched = fetcher.mock.calls.map(([url]) => url as string);
    expect(fetched.some((url) => url.includes('evil.example'))).toBe(false);
    expect(fetched.some((url) => url.startsWith('http://'))).toBe(false);
  });

  it('a failing provider is reported and the registry still works', async () => {
    const search: SearchProvider = { name: 'tavily', search: jest.fn(async () => { throw new Error('rate limited'); }) };
    const { d } = deps({ search });
    const result = await curateTopic({ topic: 'Python' }, d);
    expect(result.failed.some((f) => f.source === 'search:tavily')).toBe(true);
    expect(result.created.length).toBeGreaterThan(0);
  });

  it('is not used at all when none is configured', async () => {
    const { d } = deps({ search: null });
    expect((await curateTopic({ topic: 'Python' }, d)).usedSearch).toBe(false);
  });
});

describe('safe auto-verify: only the eight official web-development sites are VERIFIED by the agent', () => {
  it('react.dev pages are VERIFIED when the caller opts in and agent autonomy is on', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = '';
    const { d } = deps();
    const result = await curateTopic({ topic: 'React components', autoVerify: true }, d);
    expect(result.created.find((c) => c.sourceFilename === 'curator--react.md')?.stage).toBe('VERIFIED');
    expect(await rowOf('curator--react.md')).toMatchObject({ status: 'PUBLISHED', visibility: 'PUBLIC', createdBy: 'CURATOR_AGENT' });
  });

  it('without the opt-in everything stays PENDING, even react.dev', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = '';
    const { d } = deps();
    await curateTopic({ topic: 'React components' }, d);
    expect(await rowOf('curator--react.md')).toMatchObject({ status: 'DRAFT' });
  });

  it('KNOWLEDGE_AGENT_AUTONOMY=false switches the shortcut off', async () => {
    const { d } = deps();
    await curateTopic({ topic: 'React components', autoVerify: true }, d);
    expect(await rowOf('curator--react.md')).toMatchObject({ status: 'DRAFT' });
  });

  it('a registry entry on any other host (python.org, w3.org) stays PENDING even with the opt-in', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = '';
    const { d } = deps();
    await curateTopic({ topic: 'Python programming', autoVerify: true }, d);
    expect(await rowOf('curator--python.md')).toMatchObject({ status: 'DRAFT' });
    await curateTopic({ topic: 'html css web standards', autoVerify: true }, d);
    expect(await rowOf('curator--web-standards.md')).toMatchObject({ status: 'DRAFT' }); // MDN page + w3.org page: one page off the list is enough
    expect(await rowOf('curator--mdn-web-docs.md')).toMatchObject({ status: 'PUBLISHED' });
  });

  it('a mixed entry stays PENDING even when its off-list seed could not be downloaded', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = '';
    const fetcher = jest.fn(async (url: string) => {
      if (url.includes('w3.org')) throw new CuratorFetchError('HTTP_ERROR', 'HTTP 503', 503);
      return page(url);
    });
    const { d } = deps({ fetcher });
    await curateTopic({ topic: 'html css web standards', autoVerify: true }, d);
    expect(await rowOf('curator--web-standards.md')).toMatchObject({ status: 'DRAFT' });
  });

  it('a redirect to another allow-listed host cannot ride along: the FINAL address must be on the list too', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = '';
    const fetcher = jest.fn(async (url: string) => ({ ...page(url), finalUrl: 'https://www.w3.org/standards/' }));
    const { d } = deps({ fetcher });
    await curateTopic({ topic: 'React components', autoVerify: true }, d);
    expect(await rowOf('curator--react.md')).toMatchObject({ status: 'DRAFT' });
  });

  it('an entry found by the search layer stays PENDING in the same run, even on an auto-verify host', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = 'true';
    const search: SearchProvider = { name: 'brave', search: jest.fn(async () => [{ url: 'https://react.dev/reference/react/useState', title: 'useState' }]) };
    const { d } = deps({ search });
    const result = await curateTopic({ topic: 'React', autoVerify: true }, d);
    const web = result.created.filter((c) => c.sourceFilename.startsWith('curator--web-'));
    for (const c of web) expect(await rowOf(c.sourceFilename)).toMatchObject({ status: 'DRAFT', createdBy: 'CURATOR_AGENT' });
    expect(await rowOf('curator--react.md')).toMatchObject({ status: 'PUBLISHED' });
  });
});

describe('admin discovery run: material type, folder, media', () => {
  it('without autoVerify even a registry-only entry stays PENDING when autonomy is on', async () => {
    process.env.KNOWLEDGE_AGENT_AUTONOMY = 'true';
    const { d } = deps();
    const result = await curateTopic({ topic: 'Python programming' }, d);
    expect(result.created.every((c) => c.stage === 'PENDING')).toBe(true);
    expect(await rowOf('curator--python.md')).toMatchObject({ status: 'DRAFT', createdBy: 'CURATOR_AGENT' });
  });

  it('DOCS reads only the documentation / install pages of an entry, TEXT the guides', async () => {
    const docs = deps();
    await curateTopic({ topic: 'Python programming', materialType: 'DOCS', autoVerify: true }, docs.d);
    expect(docs.fetcher.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(['https://docs.python.org/3/tutorial/index.html']));
  });

  it('PHOTO / VIDEO without a search layer writes nothing and says why', async () => {
    const { d, fetcher, model } = deps();
    const result = await curateTopic({ topic: 'Python programming', materialType: 'VIDEO', autoVerify: true }, d);
    expect(result.created).toHaveLength(0);
    expect(result.skipped[0].reason).toMatch(/search layer/);
    expect(fetcher).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });

  it('VIDEO: only allow-listed links whose check passes become PENDING media entries, capped per run', async () => {
    const search: SearchProvider = { name: 'brave', search: jest.fn(async () => [
      { url: 'https://evil.example.com/v', title: 'x' },
      { url: 'https://docs.python.org/3/a', title: 'a' },
      { url: 'https://docs.python.org/3/broken', title: 'b' },
      { url: 'https://docs.python.org/3/c', title: 'c' },
      { url: 'https://docs.python.org/3/d', title: 'd' },
      { url: 'https://docs.python.org/3/e', title: 'e' },
    ]) };
    const validateLink = jest.fn(async (url: string) => (url.endsWith('broken') ? { ok: false, finalUrl: null, status: 404, reason: 'HTTP_ERROR: 404', checkedAt: new Date() } : { ok: true, finalUrl: url, status: 200, reason: null, checkedAt: new Date() }));
    const createEntry = jest.fn(async () => 'aia-hub/media/x-1');
    const { d } = deps({ search, media: { validateLink, createEntry } });
    const result = await curateTopic({ topic: 'Python programming', materialType: 'VIDEO', autoVerify: true }, d);
    expect(validateLink).not.toHaveBeenCalledWith('https://evil.example.com/v');
    expect(result.failed.map((f) => f.source)).toContain('https://docs.python.org/3/broken');
    expect(createEntry).toHaveBeenCalledTimes(3);
    for (const call of createEntry.mock.calls as unknown as Array<[string, { stage: string; mediaKind: string }]>) expect(call[1]).toMatchObject({ stage: 'PENDING', mediaKind: 'video' });
  });
});
