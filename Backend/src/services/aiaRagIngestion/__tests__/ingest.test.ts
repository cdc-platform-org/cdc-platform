// Aia RAG auto-ingestion against the test database: the PENDING + AI_ONLY copy, sha256 deduplication, folder routing and
// reuse, replacement of an outdated copy, the staff-only and consent rules, fault tolerance, and the real hooks (Course
// Mentor uploads, the knowledge-base-fed pipeline that must NOT be copied back, IAKO assistant files) including removal
// when the original is deleted. Embeddings are switched off: no AI provider is called.
import { randomUUID } from 'crypto';
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { ingestDocument, ingestText, processDocument } from '../../courseMentorAgent/documentIngestion';
import { purgeDocument } from '../../materialRights/purge';
import { TRASH_REASON } from '../../knowledgeBase/canonical';
import { updateDocument } from '../../knowledgeBase/documents';
import { deleteKnowledgeSource, uploadKnowledgeDocument } from '../../iako/iakoKnowledgeService';
import { clearKnowledgeIndex, getKnowledgeIndex } from '../../knowledgeBase/knowledgeIndex';
import { ingestIntoAiaRag, queueAiaRagIngestion, removeAutoIngested, type AiaRagMaterial } from '../ingest';
import { iakoSourceKey } from '../sources';
import { contentHash, prepareText, sourceFolderSlug } from '../policy';

jest.mock('../../courseMentorAgent/embeddings', () => ({ isEmbeddingConfigured: () => false, embedTexts: jest.fn(async () => []) }));
// The original file is optional (storeOriginal tolerates a failure); no blob account is reached from a test.
jest.mock('../../storage', () => ({ ...jest.requireActual('../../storage'), uploadToSpace: jest.fn(async () => { throw new Error('no storage in tests'); }) }));

const RUN = randomUUID().slice(0, 8); // every text is unique to this run, so an earlier run's rows never count as duplicates
const users: string[] = [];
const containers: Array<[Parameters<typeof sourceFolderSlug>[0], string]> = [];
const keys: string[] = [];
let staff = '';
let trainer = '';
let banned = '';

const designText = (n: number) =>
  `ლოგოს დიზაინი ${RUN}-${n}. Photoshop-ში და Illustrator-ში ვქმნით ლოგოს: ჯერ ესკიზი, მერე ვექტორული ფორმა.\n\nტიპოგრაფია და ბრენდინგი: შრიფტი უნდა ემთხვეოდეს ბრენდის ხასიათს. დიზაინის ბოლოს ვამოწმებთ ლოგოს პატარა ზომაზეც.`;
const webText = (n: number) =>
  `Lesson ${RUN}-${n}. HTML gives the page its structure, CSS its look and JavaScript its behaviour.\n\nWe build a small React app, keep it on GitHub and call an API with fetch. Every function is tested before the next step.`;

function material(overrides: Partial<AiaRagMaterial> = {}): AiaRagMaterial {
  const sourceKey = overrides.sourceKey ?? randomUUID();
  keys.push(sourceKey);
  return { sourceTool: 'course-mentor', sourceKey, containerId: `container-${RUN}`, courseTitle: 'გრაფიკული დიზაინი', materialTitle: 'ლოგო', fileType: 'pdf', uploadedById: staff, text: designText(1), ...overrides };
}
const docsOf = (sourceKey: string) => prisma.cdcKnowledgeDocument.findMany({ where: { originDocumentId: sourceKey }, include: { folder: { include: { parent: true } } } });
const autoName = (text: string) => `aia-auto/${contentHash(prepareText(text))}`;

async function mentorCourse(teacherId: string): Promise<string> {
  const course = await prisma.mentorCourse.create({
    data: { teacherId, title: `ვებ-პროგრამირება ${RUN}`, audience: 'სტუდენტები', goals: 'ვებ-გვერდის აწყობა', startDate: new Date('2027-01-04'), endDate: new Date('2027-03-01'), weekdays: [1, 3], minutesPerLesson: 60, joinCode: `T${randomUUID().slice(0, 10)}` },
    select: { id: true },
  });
  containers.push(['course-mentor', course.id]);
  return course.id;
}
async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean, what: string): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const value = await read();
    if (done(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}
const ready = (documentId: string) => waitFor(() => prisma.mentorSourceDocument.findUnique({ where: { id: documentId }, select: { status: true } }), (d) => d?.status === 'READY', 'READY');
const settle = () => new Promise((r) => setTimeout(r, 400)); // the queued sync runs right after READY

beforeAll(async () => {
  staff = (await createUser({ role: 'SuperAdmin', adminRole: 'SUPER_ADMIN' })).id;
  trainer = (await createUser({ role: 'Mentor' })).id;
  banned = (await createUser({ role: 'SuperAdmin', adminRole: 'MANAGER', isBanned: true })).id;
  users.push(staff, trainer, banned);
  containers.push(['course-mentor', `container-${RUN}`], ['course-mentor', `container-b-${RUN}`]);
});

afterAll(async () => {
  await prisma.cdcKnowledgeDocument.deleteMany({ where: { OR: [{ originDocumentId: { in: keys } }, { sourceFilename: { contains: RUN } }] } });
  await prisma.mentorCourse.deleteMany({ where: { teacherId: { in: users } } });
  await prisma.knowledgeFolder.deleteMany({ where: { slug: { in: containers.map(([tool, id]) => sourceFolderSlug(tool, id)) } } });
  await prisma.auditLog.deleteMany({ where: { performedById: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

afterEach(() => {
  delete process.env.AIA_RAG_AUTO_INGEST;
});

describe('ingestIntoAiaRag', () => {
  it('writes a PENDING, AI_ONLY copy into <subject> / <course> with an audit record', async () => {
    const m = material();
    const outcome = await ingestIntoAiaRag(m);
    expect(outcome).toMatchObject({ status: 'created', sourceFilename: autoName(m.text) });
    const rows = await docsOf(m.sourceKey);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toMatchObject({ status: 'DRAFT', visibility: 'AI_ONLY', resourceType: 'MANUAL_UPLOAD', title: 'ლოგო', originConsentId: null });
    expect(rows[0].folder).toMatchObject({ slug: sourceFolderSlug('course-mentor', m.containerId), nameKa: expect.stringContaining('გრაფიკული დიზაინი') });
    expect(rows[0].folder?.parent?.slug).toBe('design-graphics');
    const audit = await prisma.auditLog.findFirst({ where: { action: 'knowledge.auto-ingest', targetId: autoName(m.text) } });
    expect(audit).toMatchObject({ performedById: staff });
  });

  it('skips the same material uploaded again, even re-exported with other line endings and spaces', async () => {
    const first = material({ text: designText(2) });
    await ingestIntoAiaRag(first);
    const before = await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: autoName(first.text) } });
    const again = await ingestIntoAiaRag({ ...first, text: `  ${first.text.replace(/\n/g, '\r\n').replace(/ /g, '  ')}  ` });
    expect(again).toMatchObject({ status: 'skipped', reason: 'DUPLICATE', sourceFilename: autoName(first.text) });
    const fromOtherCourse = await ingestIntoAiaRag(material({ text: first.text, containerId: `container-b-${RUN}` }));
    expect(fromOtherCourse).toMatchObject({ status: 'skipped', reason: 'DUPLICATE' });
    expect(await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename: autoName(first.text) } })).toBe(before);
  });

  it('puts every material of a course into the one course folder, even when its own text reads as another subject', async () => {
    const a = material({ text: designText(3) });
    const b = material({ text: webText(3), materialTitle: 'HTML' });
    await ingestIntoAiaRag(a);
    await ingestIntoAiaRag(b);
    const [rowA] = await docsOf(a.sourceKey);
    const [rowB] = await docsOf(b.sourceKey);
    expect(rowB.folderId).toBe(rowA.folderId);
    expect(await prisma.knowledgeFolder.count({ where: { slug: sourceFolderSlug('course-mentor', a.containerId) } })).toBe(1);
  });

  it('replaces the older copy when the same original comes back with a new text', async () => {
    const m = material({ text: designText(4) });
    await ingestIntoAiaRag(m);
    const outcome = await ingestIntoAiaRag({ ...m, text: designText(5) });
    expect(outcome).toMatchObject({ status: 'replaced', replaced: [autoName(designText(4))] });
    const state = new Map((await docsOf(m.sourceKey)).map((row) => [row.sourceFilename, row]));
    expect(state.get(autoName(designText(4)))).toMatchObject({ status: 'ARCHIVED', trashedReason: TRASH_REASON.SUPERSEDED, version: 1 });
    expect(state.get(autoName(designText(5)))).toMatchObject({ status: 'DRAFT', version: 2 });

    // the teacher goes back to the first text: a superseded copy does not block it
    expect(await ingestIntoAiaRag({ ...m, text: designText(4) })).toMatchObject({ status: 'replaced', replaced: [autoName(designText(5))] });
    const active = (await docsOf(m.sourceKey)).filter((row) => row.status !== 'ARCHIVED');
    expect(new Set(active.map((row) => row.sourceFilename))).toEqual(new Set([autoName(designText(4))]));

    // deleting the original removes every version for good, the trashed ones too
    expect(await removeAutoIngested(m.sourceKey)).toBeGreaterThan(0);
    expect(await docsOf(m.sourceKey)).toHaveLength(0);
  });

  it('a VERIFIED copy keeps serving until the new version is verified, and the same new text twice changes nothing', async () => {
    const m = material({ text: designText(30) });
    await ingestIntoAiaRag(m);
    await updateDocument(autoName(m.text), { status: 'PUBLISHED' });
    const next = { ...m, text: designText(31) };
    expect(await ingestIntoAiaRag(next)).toMatchObject({ status: 'replaced', replaced: [autoName(m.text)] });
    expect(await ingestIntoAiaRag(next)).toMatchObject({ status: 'skipped', reason: 'DUPLICATE' });
    const statusOf = async (text: string) => (await docsOf(m.sourceKey)).find((row) => row.sourceFilename === autoName(text))?.status;
    expect([await statusOf(m.text), await statusOf(next.text)]).toEqual(['PUBLISHED', 'DRAFT']);
    await updateDocument(autoName(next.text), { status: 'PUBLISHED' });
    expect([await statusOf(m.text), await statusOf(next.text)]).toEqual(['ARCHIVED', 'PUBLISHED']);
  });

  it('a copy written before versions existed is replaced too (its key was made from its own name)', async () => {
    const m = material({ text: designText(32) });
    await ingestIntoAiaRag(m);
    await prisma.cdcKnowledgeDocument.updateMany({ where: { originDocumentId: m.sourceKey }, data: { canonicalKey: `file:${autoName(m.text)}` } });
    expect(await ingestIntoAiaRag({ ...m, text: designText(33) })).toMatchObject({ status: 'replaced', replaced: [autoName(m.text)] });
  });

  it('an original whose new text another course already holds: its own outdated copy goes to the trash', async () => {
    const other = material({ text: designText(34) });
    await ingestIntoAiaRag(other);
    const m = material({ text: designText(35) });
    await ingestIntoAiaRag(m);
    expect(await ingestIntoAiaRag({ ...m, text: other.text })).toMatchObject({ status: 'skipped', reason: 'DUPLICATE' });
    expect((await docsOf(m.sourceKey))[0]).toMatchObject({ status: 'ARCHIVED', trashedReason: TRASH_REASON.SUPERSEDED });
  });

  it('leaves a copy an admin moved to the trash in the trash', async () => {
    const m = material({ text: designText(6) });
    await ingestIntoAiaRag(m);
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: autoName(m.text) }, data: { status: 'ARCHIVED' } });
    expect(await ingestIntoAiaRag(material({ text: m.text }))).toMatchObject({ status: 'skipped', reason: 'DUPLICATE' });
    expect((await docsOf(m.sourceKey)).every((row) => row.status === 'ARCHIVED')).toBe(true);
  });

  it('takes material only from staff: a trainer (consent path instead) or a banned admin adds nothing', async () => {
    for (const uploadedById of [trainer, banned, randomUUID()]) {
      const m = material({ uploadedById, text: designText(7) });
      expect(await ingestIntoAiaRag(m)).toEqual({ status: 'skipped', reason: 'NOT_STAFF' });
      expect(await docsOf(m.sourceKey)).toHaveLength(0);
    }
  });

  it('does not duplicate a trainer consent copy of the same original', async () => {
    const m = material({ text: designText(8) });
    await prisma.cdcKnowledgeDocument.create({
      data: { sourceFilename: `trainer-share/${m.sourceKey}`, chunkIndex: 0, totalChunks: 1, content: m.text, status: 'DRAFT', visibility: 'AI_ONLY', originDocumentId: m.sourceKey, originConsentId: randomUUID() },
    });
    expect(await ingestIntoAiaRag(m)).toMatchObject({ status: 'skipped', reason: 'SHARED_BY_CONSENT' });
    expect(await docsOf(m.sourceKey)).toHaveLength(1);
    // Removing auto copies never touches the consent copy.
    expect(await removeAutoIngested(m.sourceKey)).toBe(0);
    expect(await docsOf(m.sourceKey)).toHaveLength(1);
  });

  it('skips a stray line and respects the AIA_RAG_AUTO_INGEST=false switch', async () => {
    expect(await ingestIntoAiaRag(material({ text: `მოკლე ${RUN}` }))).toMatchObject({ status: 'skipped', reason: 'TOO_SHORT' });
    process.env.AIA_RAG_AUTO_INGEST = 'false';
    const m = material({ text: designText(9) });
    expect(await ingestIntoAiaRag(m)).toEqual({ status: 'skipped', reason: 'DISABLED' });
    expect(await docsOf(m.sourceKey)).toHaveLength(0);
  });

  it('removes its copy again when the original was deleted while it was being written', async () => {
    const m = material({ text: designText(10), stillExists: async () => false });
    expect(await ingestIntoAiaRag(m)).toMatchObject({ status: 'skipped', reason: 'SOURCE_GONE' });
    expect(await docsOf(m.sourceKey)).toHaveLength(0);
  });

  it('is never visible to Aia, the homepage assistant or course assistants while PENDING', async () => {
    const m = material({ text: designText(11) });
    await ingestIntoAiaRag(m);
    clearKnowledgeIndex();
    const index = await getKnowledgeIndex();
    const name = autoName(m.text);
    expect([...index.entries, ...index.assistantEntries].some((entry) => entry.sourceFilename === name)).toBe(false);
  });
});

describe('queueAiaRagIngestion (fault tolerance)', () => {
  it('never rejects: a failure is logged and the caller carries on', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(queueAiaRagIngestion(async () => { throw new Error('database is down'); })).resolves.toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('[aiaRag] auto-ingest failed'), 'database is down');
    log.mockRestore();
  });
});

describe('upload hooks', () => {
  it('copies a staff Course Mentor upload, routes it by subject, and deletes the copy with the original', async () => {
    const courseId = await mentorCourse(staff);
    const { id } = await ingestText(courseId, 'HTML და CSS', webText(20));
    keys.push(id);
    await ready(id);
    const rows = await waitFor(() => docsOf(id), (list) => list.length > 0, 'the knowledge-base copy');
    expect(rows[0]).toMatchObject({ status: 'DRAFT', visibility: 'AI_ONLY', title: 'HTML და CSS' });
    expect(rows[0].folder).toMatchObject({ slug: sourceFolderSlug('course-mentor', courseId), nameKa: expect.stringContaining(`ვებ-პროგრამირება ${RUN}`) });
    expect(rows[0].folder?.parent?.slug).toBe('programming-web');

    await purgeDocument(courseId, id, staff);
    expect(await docsOf(id)).toHaveLength(0);
  });

  it('copies a staff file upload too', async () => {
    const courseId = await mentorCourse(staff);
    const { id } = await ingestDocument(courseId, { buffer: Buffer.from(webText(21)), originalname: `lesson-${RUN}.txt`, mimetype: 'text/plain', size: 400 });
    keys.push(id);
    await ready(id);
    const rows = await waitFor(() => docsOf(id), (list) => list.length > 0, 'the knowledge-base copy');
    expect(rows[0].title).toBe(`lesson-${RUN}.txt`);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'knowledge.auto-ingest', targetId: rows[0].sourceFilename } });
    expect(audit?.metadata).toMatchObject({ sourceTool: 'course-mentor', fileType: 'txt' });
  });

  it("leaves a trainer's Course Mentor upload in their course only", async () => {
    const courseId = await mentorCourse(trainer);
    const { id } = await ingestText(courseId, 'Private', webText(22));
    keys.push(id);
    await ready(id);
    await settle();
    expect(await docsOf(id)).toHaveLength(0);
  });

  it('does not copy knowledge-base text back (the ready-made course agent / seed call processDocument directly)', async () => {
    const courseId = await mentorCourse(staff);
    const doc = await prisma.mentorSourceDocument.create({ data: { courseId, filename: 'Verified hub document', mimeType: 'text/plain', sizeBytes: 10, status: 'PROCESSING' }, select: { id: true } });
    keys.push(doc.id);
    await processDocument(doc.id, courseId, { kind: 'text', text: webText(23) });
    await settle();
    expect(await docsOf(doc.id)).toHaveLength(0);
  });

  it('copies an IAKO assistant knowledge file and removes the copy when the file is deleted', async () => {
    const profile = await prisma.iakoAssistantProfile.create({ data: { name: `Excel ასისტენტი ${RUN}`, systemPrompt: 'x', inScope: 'Excel', createdBy: { connect: { id: staff } } }, select: { id: true } });
    containers.push(['iako-profile', profile.id]);
    try {
      const filename = `excel-${RUN}.md`;
      const text = `# Excel ${RUN}\n\nExcel-ის ცხრილში ბიუჯეტის დაგეგმვა: ფინანსები, გაყიდვები და მარკეტინგის ხარჯები ერთ ფურცელზე.\n\nSUM და VLOOKUP ფუნქციები ბიზნეს ანგარიშისთვის, spreadsheet-ის ფორმატირება და დიაგრამები.`;
      await uploadKnowledgeDocument(profile.id, { buffer: Buffer.from(text), mimetype: 'text/markdown', originalname: filename }, staff);
      const key = iakoSourceKey(profile.id, filename);
      keys.push(key);
      const rows = await waitFor(() => docsOf(key), (list) => list.length > 0, 'the IAKO copy');
      expect(rows[0].folder?.parent?.slug).toBe('business-office');
      expect(rows[0].folder?.nameKa).toContain('IAKO');

      await deleteKnowledgeSource(profile.id, filename);
      expect(await docsOf(key)).toHaveLength(0);
    } finally {
      await prisma.iakoAssistantProfile.delete({ where: { id: profile.id } });
    }
  });
});
