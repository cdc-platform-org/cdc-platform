// Custom walkthroughs: stored as JSON in SiteContent, usable as a normal item (key "custom:<id>"), ids are validated before any lookup.
const store: { content: unknown } = { content: null };
jest.mock('../../../lib/prisma', () => ({
  prisma: {
    siteContent: {
      findUnique: jest.fn(async () => (store.content ? { content: store.content } : null)),
      upsert: jest.fn(async ({ update }: { update: { content: unknown } }) => { store.content = update.content; }),
    },
    digitalProduct: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null) },
  },
}));
import { CUSTOM_ID, customKey, deleteCustomItem, getCustomItem, listCustomItems, saveCustomItem } from '../customItems';
import { getTutorialItem, listTutorialItems } from '../items';

const input = { title: { ka: 'როგორ დავრეგისტრირდეთ ბიზნესად', en: 'How to register as a business' }, description: { ka: 'ნაბიჯები', en: 'Steps' } };

describe('custom walkthroughs', () => {
  beforeEach(() => { store.content = null; });

  it('creates, reads, updates and deletes', async () => {
    const created = (await saveCustomItem(input))!;
    expect(CUSTOM_ID.test(created.id)).toBe(true);
    expect(await getCustomItem(created.id)).toMatchObject(input);
    const updated = await saveCustomItem({ ...input, title: { ka: 'ახალი', en: 'New' } }, created.id);
    expect(updated?.title.en).toBe('New');
    expect(updated?.createdAt).toBe(created.createdAt);
    expect(await saveCustomItem(input, 'abcdef0123')).toBeNull();
    expect(await deleteCustomItem(created.id)).toBe(true);
    expect(await listCustomItems()).toEqual([]);
  });

  it('is found by the item layer under its custom: key and listed first', async () => {
    const created = (await saveCustomItem(input))!;
    const facts = await getTutorialItem(customKey(created.id));
    expect(facts).toMatchObject({ kind: 'custom', title: input.title, description: input.description });
    const list = await listTutorialItems('');
    expect(list[0]).toMatchObject({ key: customKey(created.id), kind: 'custom', title: 'How to register as a business' });
    expect(await listTutorialItems('zzz-nothing')).toEqual([]);
  });

  it('never looks up a malformed id', async () => {
    expect(await getCustomItem('../../etc')).toBeNull();
    expect(await getTutorialItem('custom:nope')).toBeNull();
  });
});
