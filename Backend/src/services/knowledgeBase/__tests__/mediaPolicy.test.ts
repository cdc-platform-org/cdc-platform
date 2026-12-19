// Media policy: Aia's media tab holds CDC's own videos and photos only, and no hub entry links a third-party video
// (owner rule 2026-12-18). The pure checks, then the hub service on the real database refusing such entries.
import { prisma } from '../../../lib/prisma';
import { createHubEntry, setHubEntryStage, trashDisallowedHubEntries } from '../hubEntries';
import { assertHubUrlAllowed, firstPartyMediaHosts, isFirstPartyMediaUrl, isSitePath, isThirdPartyVideoUrl, mentionsVideoPlatform } from '../mediaPolicy';

const env = { BUNNY_CDN_HOSTNAME: 'cdc-media.b-cdn.net', AZURE_STORAGE_ACCOUNT_URL: 'https://cdcstore.blob.core.windows.net', KNOWLEDGE_FIRST_PARTY_MEDIA_HOSTS: 'media.example-cdc.org, ' } as unknown as NodeJS.ProcessEnv;

describe('pure checks', () => {
  it('recognises third-party video addresses on every common platform and subdomain', () => {
    for (const url of ['https://www.youtube.com/watch?v=abc', 'https://youtu.be/abc', 'https://m.youtube.com/shorts/x', 'https://www.youtube-nocookie.com/embed/x', 'https://i.ytimg.com/vi/x/hqdefault.jpg', 'https://player.vimeo.com/video/1', 'https://www.tiktok.com/@a/video/1', 'https://www.loom.com/share/x']) {
      expect(isThirdPartyVideoUrl(url)).toBe(true);
    }
    for (const url of ['https://nextjs.org/docs', 'https://notyoutube.com/x', '/courses/x', 'not a url']) expect(isThirdPartyVideoUrl(url)).toBe(false);
    expect(mentionsVideoPlatform('see https://youtu.be/abc for more')).toBe(true);
    expect(mentionsVideoPlatform('ვიდეო ხელმისაწვდომია youtube.com/watch?v=1 მისამართზე')).toBe(true);
    expect(mentionsVideoPlatform('HTML describes structure; CSS describes style.')).toBe(false);
  });

  it('first-party media: a site path, cdc.org.ge and its subdomains, and the platform\'s own storage / CDN hosts only', () => {
    expect(firstPartyMediaHosts(env)).toEqual(expect.arrayContaining(['cdc.org.ge', 'cdc-media.b-cdn.net', 'cdcstore.blob.core.windows.net', 'media.example-cdc.org']));
    for (const url of ['/uploads/lesson.mp4', 'https://www.cdc.org.ge/media/a.png', 'https://cdc.org.ge/v.mp4', 'https://cdc-media.b-cdn.net/a.mp4', 'https://cdcstore.blob.core.windows.net/media/a.jpg', 'https://media.example-cdc.org/x.png']) {
      expect(isFirstPartyMediaUrl(url, env)).toBe(true);
    }
    for (const url of ['https://www.youtube.com/watch?v=abc', 'https://evil-cdc.org.ge.attacker.com/a.png', 'https://other.b-cdn.net/a.mp4', 'http://www.cdc.org.ge/a.png', 'https://www.cdc.org.ge:8443/a.png', 'https://user:pw@www.cdc.org.ge/a.png', 'https://10.0.0.5/a.png', '//evil.com/a.png', 'javascript:alert(1)']) {
      expect(isFirstPartyMediaUrl(url, env)).toBe(false);
    }
  });

  it('a site path is one leading slash: "//host", "/\\host" and encoded slashes are another site', () => {
    for (const ok of ['/uploads/a.mp4', '/courses/x?y=1', '/']) expect(isSitePath(ok)).toBe(true);
    for (const bad of ['//youtube.com/watch?v=x', '/\\youtube.com/watch?v=x', '/%5Cyoutube.com/x', '/%2F%2Fyoutube.com/x', '/a\\b', 'uploads/a.mp4', '/a b']) expect(isSitePath(bad)).toBe(false);
    expect(isFirstPartyMediaUrl('/\\youtube.com/watch?v=x', env)).toBe(false);
  });

  it('a media entry must be first-party; no category may link a third-party video', () => {
    expect(() => assertHubUrlAllowed('aia-hub/media/x', 'https://www.cdc.org.ge/v.mp4', env)).not.toThrow();
    expect(() => assertHubUrlAllowed('aia-hub/media/x', 'https://developer.mozilla.org/x.png', env)).toThrow(expect.objectContaining({ code: 'THIRD_PARTY_MEDIA', status: 422 }));
    expect(() => assertHubUrlAllowed('aia-hub/links/x', 'https://www.youtube.com/watch?v=abc', env)).toThrow(expect.objectContaining({ code: 'THIRD_PARTY_VIDEO' }));
    expect(() => assertHubUrlAllowed('aia-hub/links/x', 'https://developer.mozilla.org/en-US/', env)).not.toThrow();
    expect(() => assertHubUrlAllowed('plain-doc.md', 'https://www.youtube.com/watch?v=abc', env)).toThrow(expect.objectContaining({ code: 'THIRD_PARTY_VIDEO' }));
  });
});

describe('the hub service refuses them', () => {
  const TITLE = 'Media policy test entry';
  const clean = () => prisma.cdcKnowledgeDocument.deleteMany({ where: { title: TITLE } });
  beforeEach(clean);
  afterAll(async () => {
    await clean();
    await prisma.$disconnect();
  });
  const input = (url: string) => ({ title: TITLE, url, description: 'A test entry.', topics: 'test' });

  it('a YouTube video cannot be added as media or as a link; a CDC video can', async () => {
    await expect(createHubEntry('media', input('https://www.youtube.com/watch?v=dQw4w9WgXcQ'))).rejects.toMatchObject({ code: 'THIRD_PARTY_MEDIA' });
    await expect(createHubEntry('links', input('https://youtu.be/dQw4w9WgXcQ'))).rejects.toMatchObject({ code: 'THIRD_PARTY_VIDEO' });
    expect(await prisma.cdcKnowledgeDocument.count({ where: { title: TITLE } })).toBe(0);
    const id = await createHubEntry('media', input('/uploads/aia/lesson-intro.mp4'));
    expect(id).toMatch(/^aia-hub\/media\//);
  });

  it('"/\\host" is not accepted as a site path for any hub entry', async () => {
    await expect(createHubEntry('links', input('/\\youtube.com/watch?v=dQw4w9WgXcQ'))).rejects.toMatchObject({ code: 'URL' });
    await expect(createHubEntry('media', input('/\\evil.example/a.mp4'))).rejects.toMatchObject({ code: 'URL' });
  });

  it('the policy sweep trashes active hub entries that break the rule, with the reason, and leaves CDC media alone', async () => {
    const bad = await createHubEntry('media', input('/uploads/aia/was-fine.mp4'));
    const good = await createHubEntry('media', input('/uploads/aia/fine.mp4'));
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: bad }, data: { sourceUrl: 'https://othertenant.b-cdn.net/clip.mp4' } });
    expect(await trashDisallowedHubEntries()).toEqual([bad]);
    expect(await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: bad } })).toMatchObject({ status: 'ARCHIVED', trashedReason: 'მესამე მხარის ვიდეო ან ფოტო საიტზე არ ქვეყნდება' });
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: good } })).status).toBe('PUBLISHED');
    expect(await trashDisallowedHubEntries()).toEqual([]); // idempotent
  });

  it('a third-party media entry already in the trash (moved there by the migration) can never be restored', async () => {
    const id = await createHubEntry('media', input('/uploads/aia/old.mp4'));
    await setHubEntryStage(id, 'TRASH');
    // what the migration found on production: an external video stored as a media entry
    await prisma.cdcKnowledgeDocument.updateMany({ where: { sourceFilename: id }, data: { sourceUrl: 'https://www.youtube.com/watch?v=abc' } });
    await expect(setHubEntryStage(id, 'VERIFIED')).rejects.toMatchObject({ code: 'THIRD_PARTY_MEDIA' });
    expect((await prisma.cdcKnowledgeDocument.findFirstOrThrow({ where: { sourceFilename: id } })).status).toBe('ARCHIVED');
  });
});
