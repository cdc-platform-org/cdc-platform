// Knowledge base: chunking of documents and the pure ranking of the hybrid search (keywords + vectors + folders).
// No database and no model: vectors are small hand-made arrays.
import { CHUNK_MAX_CHARS, CHUNK_TARGET_CHARS, estimateTokens, splitIntoChunks } from '../chunking';
import { VECTOR_COVER_THRESHOLD, cosine, rankEntries } from '../hybridSearch';
import type { IndexEntry } from '../knowledgeIndex';
import { stemSet, topicTerms } from '../textTerms';

describe('splitIntoChunks', () => {
  it('keeps a short text in one chunk and returns nothing for an empty one', () => {
    expect(splitIntoChunks('გრაფიკული დიზაინის საფუძვლები.')).toEqual(['გრაფიკული დიზაინის საფუძვლები.']);
    expect(splitIntoChunks('')).toEqual([]);
    expect(splitIntoChunks('  \n\n  ')).toEqual([]);
  });

  it('groups paragraphs up to the target and never exceeds the maximum', () => {
    const paragraph = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(8).trim(); // ~450 chars
    const chunks = splitIntoChunks(Array.from({ length: 12 }, () => paragraph).join('\n\n'));
    expect(chunks.length).toBeGreaterThan(3);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    expect(chunks.slice(0, -1).every((chunk) => chunk.length >= CHUNK_TARGET_CHARS / 3)).toBe(true);
  });

  it('cuts one huge paragraph on sentence borders, and a huge sentence at a space, losing no word', () => {
    const sentences = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} says something useful about the topic.`).join(' ');
    const chunks = splitIntoChunks(sentences);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(sentences);
    const oneSentence = 'word '.repeat(900).trim();
    const pieces = splitIntoChunks(oneSentence);
    expect(pieces.length).toBeGreaterThan(1);
    for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(CHUNK_MAX_CHARS);
    expect(pieces.join(' ').split(/\s+/).length).toBe(900);
  });

  it('estimates tokens cautiously and never zero', () => {
    expect(estimateTokens('a')).toBe(1);
    expect(estimateTokens('x'.repeat(300))).toBe(100);
  });
});

describe('cosine', () => {
  it('is 1 for equal directions, 0 for orthogonal, and 0 for empty or different lengths', () => {
    expect(cosine([1, 0], [2, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 3])).toBe(0);
    expect(cosine([], [])).toBe(0);
    expect(cosine([1, 2], [1, 2, 3])).toBe(0);
  });
});

function entry(content: string, over: Partial<IndexEntry> = {}): IndexEntry {
  return { chunkId: 'c', documentId: content, sourceFilename: `${content.slice(0, 8)}.md`, title: content.slice(0, 20), folderId: null, folderSlug: null, resourceType: 'MANUAL_UPLOAD', toolKey: null, content, stems: stemSet(content), contextStems: new Set<string>(), embedding: [], ...over };
}
const rank = (entries: IndexEntry[], query: string, vector: number[] | null = null, options = {}) => rankEntries(entries, { terms: topicTerms(query), vector }, options);

describe('rankEntries: keyword arm', () => {
  const design = entry('გრაფიკული დიზაინის საფუძვლები და ფერები');
  const code = entry('პროგრამირების საფუძვლები პითონზე');

  it('ranks by the share of the query\'s words and drops what shares none', () => {
    const hits = rank([code, design], 'გრაფიკული დიზაინი');
    expect(hits.map((h) => h.entry)).toEqual([design]);
    expect(hits[0]).toMatchObject({ keyword: 1, vector: null, relevant: true });
  });

  it('finds a Georgian word in another case ("დიზაინის" for "დიზაინი")', () => {
    expect(rank([design], 'დიზაინი').length).toBe(1);
  });

  it('limits to topK and to the folders asked for', () => {
    const entries = ['a', 'b', 'c'].map((x, i) => entry(`design note ${x}`, { documentId: x, folderId: i === 0 ? 'F1' : 'F2', folderSlug: i === 0 ? 'design-graphics' : 'ai-tools' }));
    expect(rank(entries, 'design', null, { topK: 2 })).toHaveLength(2);
    expect(rank(entries, 'design', null, { folderIds: ['F1'] }).map((h) => h.entry.documentId)).toEqual(['a']);
    expect(rank(entries, 'design', null, { folderSlugs: ['ai-tools'] }).map((h) => h.entry.documentId).sort()).toEqual(['b', 'c']);
  });
});

describe('rankEntries: vector arm', () => {
  // Axis 0 = "design", axis 1 = "programming": a German question and a Georgian document that share no word.
  const georgianDesign = entry('გრაფიკული დიზაინი და ფერები', { embedding: [0.9, 0.1, 0] });
  const georgianCode = entry('პროგრამირება პითონზე', { embedding: [0.05, 0.95, 0.1] });
  const german = [0.88, 0.12, 0.02];

  it('finds the document by meaning when no word is shared (any of the nine languages)', () => {
    const hits = rank([georgianCode, georgianDesign], 'Grafikdesign lernen', german);
    expect(hits[0].entry).toBe(georgianDesign);
    expect(hits[0].keyword).toBe(0);
    expect(hits[0].vector).toBeGreaterThanOrEqual(VECTOR_COVER_THRESHOLD);
    expect(hits[0].relevant).toBe(true);
    expect(hits.every((h) => h.entry !== georgianCode || !h.relevant)).toBe(true);
  });

  it('a close vector alone is "about the topic"; a far one with no shared word is not returned', () => {
    expect(rank([georgianDesign], 'Grafikdesign', german, { relevantOnly: true })).toHaveLength(1);
    expect(rank([georgianCode], 'Grafikdesign', german, { relevantOnly: true })).toHaveLength(0);
  });

  it('chunks without a vector are scored by keywords alone, so a half-embedded base still works', () => {
    const plain = entry('design principles for beginners');
    const embedded = entry('Gestaltung', { embedding: [0.9, 0.1, 0] });
    const hits = rank([plain, embedded], 'design', [0.9, 0.1, 0]);
    expect(hits.map((h) => h.entry).sort((a, b) => a.content.localeCompare(b.content))).toEqual([plain, embedded].sort((a, b) => a.content.localeCompare(b.content)));
    expect(hits.find((h) => h.entry === plain)?.vector).toBeNull();
  });

  it('with no query vector (embeddings off or failing) the ranking is keywords only', () => {
    const hits = rank([georgianDesign, georgianCode], 'Grafikdesign', null);
    expect(hits).toHaveLength(0);
  });

  it('a stored vector of another length (the embedding deployment was changed) is ignored, not compared: the chunk keeps its keyword score', () => {
    const oldModel = entry('design principles for beginners', { embedding: [0.9, 0.1, 0] }); // 3 numbers, the new query has 5
    const sameWords = entry('design principles for beginners', { embedding: [] });
    const [hit] = rank([oldModel], 'design principles', [0.5, 0.1, 0.2, 0.1, 0.1]);
    expect(hit.vector).toBeNull(); // not "cosine 0"
    expect(hit.score).toBe(rank([sameWords], 'design principles', null)[0].score);
    // ...so a one-of-two keyword match is still found (with "cosine 0" it would score 0.4 * 0.5 = 0.2 and be dropped)
    expect(rank([oldModel], 'design python', [0.5, 0.1, 0.2, 0.1, 0.1], { minScore: 0.3 })).toHaveLength(1);
  });
});
