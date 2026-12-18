# AIA RAG: retrieval design (contextual hybrid search)

How Aia, the in-course assistant and the coverage check find knowledge-base material, why it is built this way, and
when to move the vectors into pgvector. Code: `Backend/src/services/knowledgeBase/` (entry point `index.ts`).

References this design follows:
- Anthropic, *Contextual Retrieval*: prepend document context to each chunk, for the embedding AND for BM25, then fuse the two rankings. <https://www.anthropic.com/research/contextual-retrieval>
- pgvector: HNSW indexing, filtered search, hybrid search next to Postgres full-text search. <https://github.com/pgvector/pgvector>
- Prisma PostgreSQL extensions (for a future `vector` column). <https://www.prisma.io/docs/orm/v7/prisma-schema/postgresql-extensions>
- Gemini File Search / embeddings. Considered and rejected (see below). <https://aistudio.google.com/docs/file-search>

## 1. What AIA uses today (checked 2026-12-18 on `azure/main` 572eb6366)

| Layer | Where | What |
|---|---|---|
| Documents | `cdc_knowledge_documents` (`CdcKnowledgeDocument`) | Rows of up to ~4000 chars per `sourceFilename`. Each row has a folder, a status (DRAFT / PUBLISHED / ARCHIVED) and a visibility (PUBLIC / INTERNAL / AI_ONLY). |
| Chunks | `cdc_knowledge_chunks` (`CdcKnowledgeChunk`) | ~1000-char retrieval chunks with `embedding Float[]` (DOUBLE PRECISION[]) and `embeddingModel`. |
| Folders | `knowledge_folders` | A tree with Georgian and English names. Six standard top folders come from the migration. |
| Embeddings | `courseMentorAgent/embeddings.ts` | Azure OpenAI, deployment `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` (text-embedding-3-small, 1536 dims). |
| Index | `knowledgeIndex.ts` | All PUBLISHED + PUBLIC (and AI_ONLY for the course assistant) chunks are loaded into memory, cached 60 s and cleared on every change. |
| Search | `hybridSearch.ts` | Cosine in Node plus a keyword arm, with a folder filter. Falls back to keywords only when embeddings are off or failing. |

**No pgvector** (no `vector` extension, no `Unsupported("vector")` column) and **no Gemini File Search** anywhere in
the code. Mentor course libraries (`courseMentorAgent/retrieval.ts`) and the Office Tutor (`officeTutor/retrieval.ts`)
have their own `Float[]` stores and the same in-Node cosine. They are out of scope here.

## 2. Decisions

### 2.1 Extend the existing store, do not add a second one
Gemini File Search would be a second vector store holding copies of the same documents. It would have to repeat the
rules this store already enforces:
- only PUBLISHED + PUBLIC material reaches visitors and Aia;
- AI_ONLY trainer material stays with the course assistant, under the trainer's consent (`materialRights/`);
- the trash and hard-delete lifecycle;
- deleting a consented copy when the consent is withdrawn.

Every one of these would need syncing, and a missed sync leaks material. File Search would also send the documents
outside Azure, where the project's AI spend and data live. Gemini embeddings would mean re-embedding everything for no
measured gain. Rejected.

### 2.2 Contextual embeddings (`chunkContext.ts`, `embeddingIndex.ts`)
What is sent to the embedding deployment is:

```
Document: <title or cleaned file name> · Folder: <parent> › <folder> (<English path>)

<chunk text>
```

The stored chunk text does not change, so excerpts shown to Aia and to students stay the author's words. The
context is built from metadata, with no model call per chunk: no AI cost per upload, and the result is reproducible.
Anthropic's article has a model write 50-100 tokens of context per chunk. That is the next step if retrieval quality
needs it: store the text in a column, add it to `chunkContext`, and bump `CONTEXT_VERSION`.

`embeddingModel` now stores `<deployment>#ctx1` (`embeddingTag`). A chunk is *pending* when:
- it has no vector,
- its tag is NULL, or
- its tag is anything else (another deployment or an older context version).

A pending chunk keeps its old vector and keeps serving searches until the reindex replaces it. Changing how the context
is built only needs a `CONTEXT_VERSION` bump; the reindex then picks up every older vector.

### 2.3 Contextual BM25 keyword arm (`hybridSearch.ts`, `knowledgeIndex.ts`)
- **IDF weighting.** The keyword score is BM25 with binary term frequency (k1 = 0). Chunks are capped at 1,400
  characters, so repeating a word says little. The score is divided by the query's total IDF, so it stays a 0..1 share,
  but a rare word of the query now counts more than a common one. Full match = 1, as before. A query word no chunk
  contains (a typo, another language) gets the average weight of the query's known words (`queryWeights`). Its raw IDF
  would be the highest of all and push good chunks under `minScore`; with the average, "Figma Grafikdesign" still
  scores a Figma chunk 0.5, exactly as the plain share did.
- **Context words.** Each index entry carries `contextStems`: the stems of the title and of every folder name, in
  Georgian and English, that the chunk text lacks. A query word found only there counts `CONTEXT_WEIGHT` = 0.5. This is
  what lets "figma frames" find a chunk that says only "frames" inside a document titled *Figma*. A Georgian query can
  also reach an English chunk filed under a Georgian-named folder.
- **Relevance rule** (coverage check, course gate, grounding filter). It is unchanged when there is no context:
  `requiredTerms(n)` of the query words must match. Context words count toward that total, but **at least one word must
  be in the chunk text itself**, so a title or folder name alone never makes a chunk "about" a topic.
- **No Postgres full-text search** for this arm. Postgres ships no Georgian dictionary, so FTS would treat Georgian as
  `simple` (no stemming). `textTerms.ts` strips Georgian case endings, which FTS cannot.

### 2.4 Fusion stays a convex combination
`score = 0.6 · normalised cosine + 0.4 · keyword`, or `keyword` alone when a chunk has no comparable vector. The
article fuses with rank fusion. A convex combination of normalised scores is an equally standard choice, and it keeps
the 0..1 scale that `minScore` and the callers' thresholds depend on (`grounding.ts` MIN_SCORE 0.3, the default 0.25,
the coverage rule). Rank fusion would change all of them at once.

### 2.5 Index memory
Vectors are held as `Float32Array` in the index: 6 KB instead of 12 KB per 1536-dim chunk, in every App Service
instance. Cosine does not need more precision.

## 3. Rollout (no migration)
1. Deploy. Existing vectors still work. All of them are now pending (their tag lacks `#ctx1`).
2. In `/admin/aia/knowledge`, press **Reindex** until *remaining* reaches 0 (300 chunks per press). Cost: text-embedding-3-small
   is about $0.02 per 1M tokens, and a few thousand ~400-token chunks come to well under $0.05.
3. A document that is published or edited is re-embedded with its context at once (`indexDocument`).
4. A title or folder change on a published document re-embeds through `documents.ts`
   (feat/aia-rag-lifecycle-and-distillation owns that file). Until then such a vector keeps the old title.
   That is harmless: the keyword arm always reads the live title and folder.

## 4. When to move to pgvector
The in-Node index is right while it is small. Move when **any** of these holds:
- more than ~20,000 PUBLISHED chunks;
- index memory over ~150 MB per instance;
- index load over ~1 s.

Auto-ingest from every teaching tool is what will push the count up.

Path. This is an architecture change: it needs the owner's approval and an infra step.
1. Azure Database for PostgreSQL flexible server: add `vector` to the `azure.extensions` server parameter (infra, owner).
2. Prisma (6.16 here): `previewFeatures = ["postgresqlExtensions"]` in the generator, `extensions = [vector]` in the
   datasource, and a new column `embeddingV Unsupported("vector(1536)")?` next to `embedding`. Keep `Float[]` until the
   switch is verified.
3. Migration: `CREATE EXTENSION IF NOT EXISTS vector;`, then backfill `embedding_v = embedding::vector` where the
   length is 1536, then `CREATE INDEX ... USING hnsw (embedding_v vector_cosine_ops)`.
4. Vector arm: `$queryRaw` with `ORDER BY embedding_v <=> $1 LIMIT k`, filtered on status / visibility / folder in the
   same query. For filtered queries, set `hnsw.iterative_scan` (pgvector >= 0.8) so filtering does not starve the result.
5. The keyword arm and the fusion stay in Node (Georgian stemming, see 2.3). The vector arm returns the top ~100 ids
   with their cosine. The index then no longer needs to hold vectors at all.
