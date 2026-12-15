// Publishing a screen recording: it becomes that language's video of the item, next to the languages already rendered.
const store: { content: unknown } = { content: null };
jest.mock('../../../lib/prisma', () => ({
  prisma: {
    siteContent: {
      findUnique: jest.fn(async () => (store.content ? { content: store.content } : null)),
      upsert: jest.fn(async ({ update }: { update: { content: unknown } }) => { store.content = update.content; }),
    },
  },
}));
import { readRecords, saveLanguageResult } from '../jobs';

const result = (mp4Url: string) => ({ mp4Url, srt: '1\n00:00:00,000 --> 00:00:01,000\nHi\n', seconds: 40, renderedAt: '2026-12-13T00:00:00.000Z', source: 'screen-recording' as const });

describe('saveLanguageResult', () => {
  beforeEach(() => { store.content = null; });

  it('stores a recording under the item and language, flagged as a screen recording', async () => {
    await saveLanguageResult('tool:qr-generator', 'LEGO QR Generator', 'ka', result('https://cdn.test/ka.mp4'));
    const rec = (await readRecords())['tool:qr-generator'];
    expect(rec.title).toBe('LEGO QR Generator');
    expect(rec.ka?.mp4Url).toBe('https://cdn.test/ka.mp4');
    expect(rec.ka?.source).toBe('screen-recording');
  });

  it('keeps the other languages and replaces only the uploaded one', async () => {
    await saveLanguageResult('tool:qr-generator', 'T', 'en', result('https://cdn.test/en-1.mp4'));
    await saveLanguageResult('tool:qr-generator', 'T', 'ka', result('https://cdn.test/ka.mp4'));
    await saveLanguageResult('tool:qr-generator', 'T', 'en', result('https://cdn.test/en-2.mp4'));
    const rec = (await readRecords())['tool:qr-generator'];
    expect(rec.en?.mp4Url).toBe('https://cdn.test/en-2.mp4');
    expect(rec.ka?.mp4Url).toBe('https://cdn.test/ka.mp4');
  });
});
