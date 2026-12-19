// Knowledge base: contextual embeddings on the real database (the embedding model is mocked). What is sent to the model is
// the chunk WITH its document title and folder path, the stored chunk text stays the author's words, the vector is tagged
// with the context version, and a vector from before contextual retrieval keeps serving until the reindex replaces it.
// Only documents under ctx-test/ are created and removed, so other data in the shared test database is left alone.
import { prisma } from '../../../lib/prisma';
import { AZURE_OPENAI_EMBEDDING_DEPLOYMENT } from '../../../utils/env';
import { embedTexts } from '../../courseMentorAgent/embeddings';
import { embeddingTag } from '../chunkContext';
import { embedPendingChunks, indexDocument } from '../embeddingIndex';
import { clearKnowledgeIndex, getKnowledgeIndex } from '../knowledgeIndex';
import { stemOf } from '../textTerms';

jest.mock('../../courseMentorAgent/embeddings', () => ({ isEmbeddingConfigured: jest.fn(() => true), embedTexts: jest.fn() }));
const embed = jest.mocked(embedTexts);

const PREFIX = 'ctx-test/';
const cleanUp = () => prisma.cdcKnowledgeDocument.deleteMany({ where: { sourceFilename: { startsWith: PREFIX } } });

async function addDocument(file: string, content: string, title: string | null) {
  const folder = await prisma.knowledgeFolder.findUniqueOrThrow({ where: { slug: 'design-graphics' }, select: { id: true } });
  const doc = await prisma.cdcKnowledgeDocument.create({
    data: { sourceFilename: `${PREFIX}${file}`, chunkIndex: 0, totalChunks: 1, content, title, status: 'PUBLISHED', visibility: 'PUBLIC', folderId: folder.id },
  });
  clearKnowledgeIndex();
  return doc;
}

beforeEach(async () => {
  await cleanUp();
  embed.mockReset();
  embed.mockImplementation(async (texts: string[]) => texts.map(() => [0.1, 0.2, 0.3]));
});

afterAll(async () => {
  await cleanUp();
  clearKnowledgeIndex();
  await prisma.$disconnect();
});

describe('contextual embeddings', () => {
  it('embeds the chunk with its title and folder path, stores the plain chunk, and tags the vector with the context version', async () => {
    await addDocument('figma.md', 'Frames hold the layers of a screen.', 'Figma საფუძვლები');
    const result = await indexDocument(`${PREFIX}figma.md`);
    expect(result).toEqual({ chunks: 1, embedding: 'done' });

    const [input] = embed.mock.calls[0][0];
    expect(input).toBe('Document: Figma საფუძვლები · Folder: დიზაინი და გრაფიკა (Design & Graphics)\n\nFrames hold the layers of a screen.');
    const chunk = await prisma.cdcKnowledgeChunk.findFirstOrThrow({ where: { document: { sourceFilename: `${PREFIX}figma.md` } } });
    expect(chunk.content).toBe('Frames hold the layers of a screen.');
    expect(chunk.embeddingModel).toBe(embeddingTag(AZURE_OPENAI_EMBEDDING_DEPLOYMENT));
  });

  it('a vector made before contextual retrieval (bare deployment name, or no tag) keeps serving, and is pending until re-embedded', async () => {
    const old = await addDocument('old.md', 'Kerning between letters.', 'Typography');
    const untagged = await addDocument('untagged.md', 'Leading between lines.', 'Typography');
    await prisma.cdcKnowledgeChunk.create({ data: { documentId: old.id, chunkIndex: 0, content: 'Kerning between letters.', embedding: [1, 0, 0], embeddingModel: AZURE_OPENAI_EMBEDDING_DEPLOYMENT, tokenCount: 5 } });
    await prisma.cdcKnowledgeChunk.create({ data: { documentId: untagged.id, chunkIndex: 0, content: 'Leading between lines.', embedding: [0, 1, 0], tokenCount: 5 } });

    const before = (await getKnowledgeIndex()).entries.find((entry) => entry.documentId === old.id)!;
    expect(Array.from(before.embedding)).toEqual([1, 0, 0]);

    for (const file of ['old.md', 'untagged.md']) {
      expect(await embedPendingChunks(300, `${PREFIX}${file}`)).toMatchObject({ embedded: 1, remaining: 0, failed: false });
    }
    const chunks = await prisma.cdcKnowledgeChunk.findMany({ where: { document: { sourceFilename: { startsWith: PREFIX } } } });
    expect(chunks.map((chunk) => chunk.embeddingModel)).toEqual([embeddingTag(AZURE_OPENAI_EMBEDDING_DEPLOYMENT), embeddingTag(AZURE_OPENAI_EMBEDDING_DEPLOYMENT)]);
    // Nothing left to do: a second run sends nothing to the model.
    embed.mockClear();
    expect(await embedPendingChunks(300, `${PREFIX}old.md`)).toMatchObject({ embedded: 0, remaining: 0 });
    expect(embed).not.toHaveBeenCalled();
  });

  it('the index carries the context words a chunk lacks (title, folder names in both languages) and the vector as a Float32Array', async () => {
    const doc = await addDocument('frames.md', 'Frames hold the layers of a screen.', 'Figma basics');
    await indexDocument(`${PREFIX}frames.md`);
    const entry = (await getKnowledgeIndex()).entries.find((item) => item.documentId === doc.id)!;
    expect(entry.embedding).toBeInstanceOf(Float32Array);
    expect(entry.contextStems.has(stemOf('figma'))).toBe(true);
    expect(entry.contextStems.has(stemOf('graphics'))).toBe(true);
    expect(entry.contextStems.has(stemOf('დიზაინი'))).toBe(true);
    // A word the chunk itself holds is not repeated as context.
    expect(entry.stems.has(stemOf('frames'))).toBe(true);
    expect(entry.contextStems.has(stemOf('frames'))).toBe(false);
  });
});
