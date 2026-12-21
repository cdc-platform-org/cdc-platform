/**
 * Test helper: an in-memory cdc_knowledge_documents table that really applies the filters the services send (ids, names, canonical
 * keys, status, visibility, folders), so a test that removes a document cannot pass because a mock ignored the filter.
 */
export interface FakeDocument {
  id: string; sourceFilename: string; title: string; status: 'PUBLISHED' | 'DRAFT' | 'ARCHIVED'; visibility: 'PUBLIC' | 'INTERNAL' | 'AI_ONLY';
  canonicalKey: string | null; version: number; chunkIndex: number; folderId: string | null; sourceType: string | null;
}

export const fakeDocument = (sourceFilename: string, over: Partial<FakeDocument> = {}): FakeDocument => ({
  id: `doc-${sourceFilename}`, sourceFilename, title: sourceFilename, status: 'PUBLISHED', visibility: 'PUBLIC', canonicalKey: `file:${sourceFilename}`,
  version: 1, chunkIndex: 0, folderId: null, sourceType: null, ...over,
});

type Where = Record<string, unknown>;
function matches(row: FakeDocument, where: Where): boolean {
  return Object.entries(where).every(([field, rule]) => {
    if (field === 'OR') return (rule as Where[]).some((w) => matches(row, w));
    if (!(field in row)) throw new Error(`fakeKnowledgeDocuments: unknown field ${field}`);
    const value = row[field as keyof FakeDocument];
    if (rule !== null && typeof rule === 'object') {
      if (!Array.isArray((rule as { in?: unknown }).in)) throw new Error(`fakeKnowledgeDocuments: unsupported filter on ${field}`);
      return (rule as { in: unknown[] }).in.includes(value);
    }
    return value === rule;
  });
}

export const findIn = (table: () => FakeDocument[]) => async (args: { where: Where }) => table().filter((row) => matches(row, args.where));
