// Knowledge base: contextual retrieval - the context line a chunk is embedded with, and the contextual BM25 keyword arm.
// Pure: no database, no model; vectors are not involved (the vector arm is covered in chunkingAndSearch.test.ts).
import { CONTEXT_VERSION, chunkContext, contextWords, contextualEmbeddingInput, documentLabel, embeddingTag } from '../chunkContext';
import { CONTEXT_WEIGHT, idf, queryWeights, rankEntries } from '../hybridSearch';
import type { IndexEntry } from '../knowledgeIndex';
import { stemSet, topicTerms } from '../textTerms';

const designFolder = { nameKa: 'დიზაინი და გრაფიკა', nameEn: 'Design & graphics', parent: null };

describe('chunkContext', () => {
  it('names the document by its title, else by its file name without folder prefix and extension; a hub entry without a title has none', () => {
    expect(documentLabel({ title: '  Figma  საფუძვლები ', sourceFilename: 'x.md' })).toBe('Figma საფუძვლები');
    expect(documentLabel({ title: null, sourceFilename: 'startup-english/01-elevator-pitch_storytelling.md' })).toBe('01 elevator pitch storytelling');
    expect(documentLabel({ title: null, sourceFilename: 'aia-hub/3f1c2b' })).toBe('');
  });

  it('builds one line with the title and the folder path in Georgian and English', () => {
    expect(chunkContext({ title: 'Figma', sourceFilename: 'f.md', folder: { nameKa: 'Figma', nameEn: 'Figma', parent: designFolder } })).toBe(
      'Document: Figma · Folder: დიზაინი და გრაფიკა › Figma (Design & graphics › Figma)'
    );
    expect(chunkContext({ title: null, sourceFilename: 'aia-hub/1', folder: null })).toBe('');
    expect(chunkContext({ title: 'x'.repeat(500), sourceFilename: 'f.md', folder: designFolder }).length).toBeLessThanOrEqual(300);
  });

  it('gives the keyword arm the bare words (no labels), both languages', () => {
    const words = contextWords({ title: 'Figma', sourceFilename: 'f.md', folder: designFolder });
    expect(words).toContain('Design & graphics');
    expect(words).toContain('დიზაინი და გრაფიკა');
    expect(words).not.toMatch(/Document:|Folder:/);
  });

  it('embeds the context line before the chunk, and the chunk alone when there is no context', () => {
    expect(contextualEmbeddingInput('Document: Figma', 'Frames hold layers.')).toBe('Document: Figma\n\nFrames hold layers.');
    expect(contextualEmbeddingInput('', 'Frames hold layers.')).toBe('Frames hold layers.');
  });

  it('tags a vector with the deployment AND the context version, so a new context version makes old vectors pending', () => {
    expect(embeddingTag('text-embedding-3-small')).toBe(`text-embedding-3-small#${CONTEXT_VERSION}`);
    expect(embeddingTag('text-embedding-3-small')).not.toBe('text-embedding-3-small');
  });
});

describe('idf and queryWeights', () => {
  it('weighs a rare word above a common one and is never negative', () => {
    expect(idf(1, 100)).toBeGreaterThan(idf(50, 100));
    expect(idf(100, 100)).toBeGreaterThan(0);
    expect(idf(0, 0)).toBeGreaterThan(0);
  });

  it('gives a word no chunk contains the average weight of the known words, not the highest weight of all', () => {
    const [common, rare, unknown] = queryWeights([50, 2, 0], 100);
    expect(rare).toBeGreaterThan(common);
    expect(unknown).toBeCloseTo((common + rare) / 2);
    expect(queryWeights([0, 0], 100)).toEqual([1, 1]);
  });
});

/** `context` = the words of the chunk's title and folder names (what knowledgeIndex.ts reads from contextWords). */
function entry(content: string, context = ''): IndexEntry {
  const stems = stemSet(content);
  const contextStems = new Set([...stemSet(context)].filter((stem) => !stems.has(stem)));
  return { chunkId: content, documentId: content, sourceFilename: `${content.slice(0, 8)}.md`, title: '', folderId: null, folderSlug: null, resourceType: 'MANUAL_UPLOAD', toolKey: null, content, stems, contextStems, embedding: [] };
}
const rank = (entries: IndexEntry[], query: string, options = {}) => rankEntries(entries, { terms: topicTerms(query), vector: null }, options);

describe('rankEntries: contextual BM25 keyword arm', () => {
  it('a chunk holding the rare word of the query outranks one holding only the common word', () => {
    // "colours" is in every chunk, "kerning" in one: matching "kerning" is the stronger evidence.
    const common = ['colours of a palette', 'colours and contrast', 'colours for print', 'colours on screen'].map((text) => entry(text));
    const rare = entry('kerning between letters');
    const hits = rank([...common, rare], 'colours kerning', { minScore: 0 });
    expect(hits[0].entry).toBe(rare);
    expect(hits[0].keyword).toBeGreaterThan(0.5);
    expect(hits.find((hit) => hit.entry === common[0])!.keyword).toBeLessThan(0.5);
  });

  it('a query word the base does not hold (a typo, another language) does not push a good chunk under minScore', () => {
    // "figma" is in a fifth of 500 chunks (low IDF), "grafikdesign" in none: with its raw IDF a Figma chunk would score ~0.22,
    // under the default minScore 0.25, and nothing would be returned.
    const figma = Array.from({ length: 100 }, (_, i) => entry(`figma lesson ${i}`));
    const others = Array.from({ length: 400 }, (_, i) => entry(`unrelated note ${i}`));
    const hits = rank([...others, ...figma], 'Figma Grafikdesign');
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].keyword).toBeCloseTo(0.5);
  });

  it('a chunk that holds every query word still scores 1, whatever the weights', () => {
    const hits = rank([entry('colours and kerning'), entry('colours only')], 'colours kerning');
    expect(hits[0]).toMatchObject({ keyword: 1, relevant: true });
  });

  it('the document title and folder let a chunk that no longer names its subject be found, at half weight', () => {
    // A chunk cut out of a Figma guide: the text says "frames", only the title says "Figma".
    const figmaChunk = entry('frames hold the layers of a screen', 'Figma basics დიზაინი და გრაფიკა Design & graphics');
    const otherFrames = entry('frames of a bicycle and their materials');
    const hits = rank([otherFrames, figmaChunk], 'figma frames');
    expect(hits[0].entry).toBe(figmaChunk);
    expect(hits[0].relevant).toBe(true); // two of two words: one in the text, one in the context
    expect(hits[0].keyword).toBeLessThan(1); // ...but the context word counts CONTEXT_WEIGHT
    expect(hits[0].keyword).toBeGreaterThan(hits.find((hit) => hit.entry === otherFrames)?.keyword ?? 0);
    expect(CONTEXT_WEIGHT).toBe(0.5);
  });

  it('a chunk whose own text holds none of the query words is never "about" it by keywords, whatever its title says', () => {
    const onlyTitle = entry('click the plus button to start', 'Figma basics');
    expect(rank([onlyTitle], 'figma', { relevantOnly: true })).toHaveLength(0);
    const [hit] = rank([onlyTitle], 'figma', { minScore: 0 });
    expect(hit).toMatchObject({ relevant: false, keyword: CONTEXT_WEIGHT });
  });

  it('a folder name in Georgian lets a Georgian query reach an English chunk filed under it, as a ranking signal only', () => {
    const english = entry('grid systems and layout rules', 'Layout დიზაინი და გრაფიკა Design & graphics');
    const unrelated = entry('grid computing clusters');
    const hits = rank([unrelated, english], 'grid დიზაინი');
    expect(hits[0].entry).toBe(english);
  });
});
