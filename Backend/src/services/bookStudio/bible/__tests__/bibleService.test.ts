/** Bible storage against the real test DB: versioning, hashes, optimistic concurrency, lock/unlock/stale. */
import { prisma } from '../../../../lib/prisma';
import { createUser } from '../../../../test/factories';
import { Bible } from '../../../../schemas/bookStudioBible';
import { createStudioProject } from '../../projects';
import { sampleBible } from '../../__tests__/fixtures';
import { BibleConflictError, BibleInputError, BibleLockedError, clearStaleParts, getBibleVersion, getOrCreateBible, listBibleVersions, lockBiblePart, saveBible, unlockBiblePart } from '../bibleService';

let adminId: string;
let projectId: string;
const clone = (b: Bible): Bible => JSON.parse(JSON.stringify(b));

beforeAll(async () => {
  adminId = (await createUser({ adminRole: 'SUPER_ADMIN' })).id;
  projectId = (await createStudioProject(adminId, { title: 'Bible test', genre: 'productivity', language: 'EN', trimPreset: '6x9', paperType: 'white', bleed: false, modules: ['book-engine'] })).id;
});
afterAll(async () => {
  await prisma.studioAuditLog.deleteMany({ where: { actorId: adminId } });
  await prisma.studioProject.deleteMany({ where: { createdById: adminId } });
  await prisma.user.deleteMany({ where: { id: adminId } });
  await prisma.$disconnect();
});

describe('Bible versioning', () => {
  test('first read creates version 1 with a snapshot; saving the same content is a no-op', async () => {
    const row = await getOrCreateBible(projectId);
    expect(row.version).toBe(1);
    expect((await listBibleVersions(projectId)).map((v) => v.version)).toEqual([1]);
    const same = await saveBible(projectId, row.json, { adminId, expectedVersion: 1 });
    expect(same.changed).toBe(false);
    expect((await listBibleVersions(projectId)).length).toBe(1);
  });

  test('an edit creates version 2 with a new hash and keeps version 1 immutable', async () => {
    const v1 = await getOrCreateBible(projectId);
    const next = sampleBible(projectId, 'EN');
    const { bible, changed } = await saveBible(projectId, next, { adminId, expectedVersion: 1, note: 'first real edit' });
    expect(changed).toBe(true);
    expect(bible.version).toBe(2);
    expect(bible.contentHash).not.toBe(v1.contentHash);
    const snap1 = await getBibleVersion(projectId, 1);
    expect(snap1?.contentHash).toBe(v1.contentHash);
    expect((await getBibleVersion(projectId, 2))?.note).toBe('first real edit');
  });

  test('a stale editor (wrong expectedVersion) is refused, and two concurrent saves from one version: exactly one wins', async () => {
    const cur = await getOrCreateBible(projectId);
    const a = clone(sampleBible(projectId, 'EN')); a.premise.logline = 'edit A';
    const b = clone(sampleBible(projectId, 'EN')); b.premise.logline = 'edit B';
    const results = await Promise.allSettled([
      saveBible(projectId, a, { adminId, expectedVersion: cur.version }),
      saveBible(projectId, b, { adminId, expectedVersion: cur.version }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(BibleConflictError);
    const after = await getOrCreateBible(projectId);
    expect(after.version).toBe(cur.version + 1);
    await expect(saveBible(projectId, sampleBible(projectId, 'EN'), { adminId, expectedVersion: 1 })).rejects.toBeInstanceOf(BibleConflictError);
  });

  test('invalid shape, foreign projectId and a language change are rejected', async () => {
    const cur = await getOrCreateBible(projectId);
    await expect(saveBible(projectId, { nope: true }, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleInputError);
    const foreign = clone(sampleBible(projectId, 'EN')); foreign.meta.projectId = 'someone-else';
    await expect(saveBible(projectId, foreign, { adminId, expectedVersion: cur.version })).rejects.toThrow(/projectId/);
    await expect(saveBible(projectId, sampleBible(projectId, 'KA'), { adminId, expectedVersion: cur.version })).rejects.toThrow(/language/);
  });
});

describe('lock and stale logic', () => {
  test('locked visual and a locked character look cannot be changed; story fields stay editable', async () => {
    let cur = await getOrCreateBible(projectId);
    await lockBiblePart(projectId, 'visual', adminId);
    await lockBiblePart(projectId, 'character:mari', adminId);
    cur = await getOrCreateBible(projectId);

    const visual = clone(cur.json as Bible); visual.visual.artDirection = 'neon';
    await expect(saveBible(projectId, visual, { adminId, expectedVersion: cur.version })).rejects.toMatchObject({ parts: ['visual'] });

    const look = clone(cur.json as Bible); look.characters[0].physical.hair = 'bald';
    await expect(saveBible(projectId, look, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleLockedError);

    const removed = clone(cur.json as Bible); removed.characters = [];
    await expect(saveBible(projectId, removed, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleLockedError);

    const story = clone(cur.json as Bible); story.characters[0].personality.motivations = 'wants a calmer week';
    await expect(saveBible(projectId, story, { adminId, expectedVersion: cur.version })).resolves.toMatchObject({ changed: true });
  });

  test('unlock marks the part stale; re-locking clears stale; unknown parts are refused', async () => {
    const unlocked = await unlockBiblePart(projectId, 'visual', adminId);
    expect(unlocked.lockedParts).toEqual(['character:mari']);
    expect(unlocked.staleParts).toEqual(['visual']);
    const cur = await getOrCreateBible(projectId);
    const visual = clone(cur.json as Bible); visual.visual.artDirection = 'warm watercolour';
    await expect(saveBible(projectId, visual, { adminId, expectedVersion: cur.version })).resolves.toMatchObject({ changed: true });
    const relocked = await lockBiblePart(projectId, 'visual', adminId);
    expect(relocked.staleParts).toEqual(['visual']); // re-locking rebuilds nothing, so it must not declare assets current
    expect((await clearStaleParts(projectId, ['visual'])).staleParts).toEqual([]); // only the rebuild step clears it
    await expect(lockBiblePart(projectId, 'plot', adminId)).rejects.toBeInstanceOf(BibleInputError);
    await expect(lockBiblePart(projectId, 'character:ghost', adminId)).rejects.toBeInstanceOf(BibleInputError);
    await expect(unlockBiblePart(projectId, 'character:ghost', adminId)).rejects.toBeInstanceOf(BibleInputError);
    expect((await prisma.studioAuditLog.count({ where: { actorId: adminId, action: 'bible.unlock', projectId } }))).toBe(1);
  });
});

describe('stricter rules found in review', () => {
  test('everything in the canonical descriptor is frozen for a locked character (age, name, role), not only the look', async () => {
    const cur = await getOrCreateBible(projectId);
    const age = clone(cur.json as Bible); age.characters[0].ageAppearance = '70';
    await expect(saveBible(projectId, age, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleLockedError);
    const role = clone(cur.json as Bible); role.characters[0].role = 'villain';
    await expect(saveBible(projectId, role, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleLockedError);
  });

  test('duplicate character ids cannot be used to slip past the lock check', async () => {
    const cur = await getOrCreateBible(projectId);
    const twin = clone(cur.json as Bible); twin.characters.push({ ...JSON.parse(JSON.stringify(twin.characters[0])), physical: { distinctiveMarks: [], hair: 'bald' } });
    await expect(saveBible(projectId, twin, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleInputError);
  });

  test('keys that later phases use as blob paths or SSML values are pinned now', async () => {
    const cur = await getOrCreateBible(projectId);
    const evil = clone(cur.json as Bible); evil.characters[0].visualRef.sheetKeys.front = '../../etc/passwd';
    await expect(saveBible(projectId, evil, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleInputError);
    const ssml = clone(cur.json as Bible); ssml.characters[0].voice.providerMap.ssmlStyle = '"><prosody';
    await expect(saveBible(projectId, ssml, { adminId, expectedVersion: cur.version })).rejects.toBeInstanceOf(BibleInputError);
  });

  test('two simultaneous locks both survive (no lost update)', async () => {
    const p2 = (await createStudioProject(adminId, { title: 'Lock race', genre: 'x', language: 'EN', trimPreset: '6x9', paperType: 'white', bleed: false, modules: ['book-engine'] })).id;
    const cur = await getOrCreateBible(p2);
    await saveBible(p2, sampleBible(p2, 'EN'), { adminId, expectedVersion: cur.version });
    await Promise.all([lockBiblePart(p2, 'visual', adminId), lockBiblePart(p2, 'character:mari', adminId)]);
    expect((await getOrCreateBible(p2)).lockedParts).toEqual(['character:mari', 'visual']);
  });
});
