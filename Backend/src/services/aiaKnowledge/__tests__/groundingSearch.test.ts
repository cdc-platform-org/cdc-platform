// Aia grounding: how the hits of the knowledge base become excerpts (search is stubbed, no database):
// each query part is searched on its own (a long message must not dilute the goal), one document = one file name
// (a 20-part upload may not fill every slot), and a hit that only "looks a little similar" is not verified knowledge.
import { retrieveGrounding } from '../grounding';
import { searchKnowledge } from '../../knowledgeBase';
import type { SearchHit } from '../../knowledgeBase';

jest.mock('../../knowledgeBase', () => ({
  searchKnowledge: jest.fn(),
  getKnowledgeIndex: jest.fn(async () => ({ installUrls: new Map<string, string>() })),
}));
const search = jest.mocked(searchKnowledge);

function hit(file: string, chunk: string, over: Partial<SearchHit> = {}, content = `text of ${chunk}`): SearchHit {
  return {
    entry: { chunkId: chunk, documentId: `row-${chunk}`, sourceFilename: file, title: file, folderId: null, folderSlug: null, resourceType: 'MANUAL_UPLOAD', toolKey: null, content, stems: new Set<string>(), contextStems: new Set<string>(), embedding: [] },
    score: 0.6, keyword: 0.6, vector: null, relevant: true, ...over,
  };
}

beforeEach(() => search.mockReset());

describe('retrieveGrounding', () => {
  it('caps excerpts per FILE, not per row: a long upload cannot take every slot', async () => {
    search.mockResolvedValue({ mode: 'keyword', hits: [1, 2, 3, 4, 5, 6].map((i) => hit('big-upload.pdf', `a${i}`, { score: 0.9 - i / 100 })).concat([hit('other.md', 'b1', { score: 0.4 })]) });
    const result = await retrieveGrounding('graphic design');
    expect(result?.excerpts.filter((e) => e.title === 'big-upload.pdf')).toHaveLength(2);
    expect(result?.excerpts.map((e) => e.title)).toContain('other.md');
  });

  it('searches every part of the query on its own and keeps the best score per chunk', async () => {
    search.mockImplementation(async (query: string) => (query === 'design goal'
      ? { mode: 'keyword' as const, hits: [hit('design.md', 'c1', { score: 0.7 })] }
      : { mode: 'keyword' as const, hits: [hit('design.md', 'c1', { score: 0.4 }), hit('python.md', 'c2', { score: 0.5 })] }));
    const result = await retrieveGrounding(['design goal', 'a long message about days of the week and minutes per day']);
    expect(search).toHaveBeenCalledTimes(2);
    expect(result?.excerpts.map((e) => e.title)).toEqual(['design.md', 'python.md']); // c1 once (0.7), then c2 (0.5)
  });

  it('a hit with no shared word that does not pass the coverage rule is not "verified knowledge"; a covered vector-only hit is', async () => {
    search.mockResolvedValue({ mode: 'hybrid', hits: [hit('weak.md', 'w', { keyword: 0, relevant: false, vector: 0.41, score: 0.312 }), hit('strong.md', 's', { keyword: 0, relevant: true, vector: 0.8, score: 0.4 })] });
    const result = await retrieveGrounding('Grafikdesign');
    expect(result?.excerpts.map((e) => e.title)).toEqual(['strong.md']);
    expect(result?.mode).toBe('hybrid');
  });

  it('returns null when nothing is left, and for empty input', async () => {
    search.mockResolvedValue({ mode: 'keyword', hits: [hit('weak.md', 'w', { keyword: 0, relevant: false, vector: 0.41, score: 0.312 })] });
    expect(await retrieveGrounding('something')).toBeNull();
    expect(await retrieveGrounding(['', '   '])).toBeNull();
    search.mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await retrieveGrounding('anything')).toBeNull(); // grounding is never required
  });

  it('tells onFailure when the lookup itself broke, but not when it simply found nothing', async () => {
    const failed = jest.fn();
    search.mockResolvedValue({ mode: 'keyword', hits: [] });
    expect(await retrieveGrounding('nothing here', { onFailure: failed })).toBeNull();
    expect(failed).not.toHaveBeenCalled();
    search.mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await retrieveGrounding('anything', { onFailure: failed })).toBeNull();
    expect(failed).toHaveBeenCalledTimes(1);
  });
});
