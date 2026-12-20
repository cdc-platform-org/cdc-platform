/**
 * Request validation for the knowledge library admin API (routes/admin/adminKnowledgeLibrary.ts).
 * Every body schema is STRICT: an unknown key (createdBy, sourceGapId, ...) is a 400, so nothing can be written that the
 * admin UI does not offer. Logic lives in services/knowledgeBase and services/knowledgeCurator.
 */
import { z } from 'zod';

const status = z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']);
const visibility = z.enum(['PUBLIC', 'INTERNAL']);
const resourceType = z.enum(['OFFICIAL_INSTALL', 'OFFICIAL_DOCS', 'TUTORIAL', 'AI_TOOL', 'MANUAL_UPLOAD']);

export const folderCreateSchema = z
  .object({
    nameKa: z.string().trim().min(1).max(80),
    nameEn: z.string().trim().max(80).optional(),
    parentId: z.string().uuid().nullable().optional(),
    description: z.string().trim().max(300).nullable().optional(),
  })
  .strict();

export const folderUpdateSchema = z
  .object({
    nameKa: z.string().trim().min(1).max(80).optional(),
    nameEn: z.string().trim().max(80).optional(),
    parentId: z.string().uuid().nullable().optional(),
    description: z.string().trim().max(300).nullable().optional(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    stalenessDays: z.number().int().min(1).max(3650).nullable().optional(),
  })
  .strict();

export const documentListQuerySchema = z.object({
  folderId: z.string().uuid().optional(),
  status: status.optional(),
  visibility: visibility.optional(),
  type: resourceType.optional(),
  q: z.string().trim().max(100).optional(),
});

export const documentPatchSchema = z
  .object({
    sourceFilename: z.string().min(1).max(300),
    status: status.optional(),
    visibility: visibility.optional(),
    folderId: z.string().uuid().optional(),
    title: z.string().trim().max(160).nullable().optional(),
    resourceType: resourceType.optional(),
    toolKey: z.string().trim().max(40).nullable().optional(),
    sourceUrl: z.string().trim().max(500).nullable().optional(),
    officialInstallUrl: z.string().trim().max(500).nullable().optional(),
    content: z.string().max(6000).optional(),
  })
  .strict();

export const curatorRunSchema = z
  .object({
    gapId: z.string().uuid().optional(),
    topic: z.string().trim().min(2).max(160).optional(),
    materialType: z.enum(['TEXT', 'DOCS', 'PHOTO', 'VIDEO']).optional(),
    folderId: z.string().uuid().optional(),
  })
  .strict()
  .refine((body) => body.gapId || body.topic, { message: 'Give a gapId or a topic.' });

export const freshnessSchema = z.object({ force: z.boolean().optional() }).strict();

// RAG hygiene queue (services/knowledgeBase/issues.ts): the admin trashes up to 100 chosen problems at once.
export const issueTrashSchema = z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }).strict();
export const issueIdSchema = z.string().uuid();

// ---- ingestion (routes/admin/adminKnowledgeIngestion.ts) ---------------------------------------------------------------------
// One bad item never fails the whole import: the shape is checked here, folders, addresses and texts per item in the service
// (knowledgeCurator/bulkImport.ts). Unknown fields of an item are dropped (a pasted list may carry extra notes).
const bulkItemSchema = z.object({
  title: z.string().trim().min(2).max(160),
  folderId: z.string().uuid().optional(),
  folderSlug: z.string().trim().min(1).max(60).optional(),
  content: z.string().max(60_000).optional(),
  originUrl: z.string().trim().max(500).optional(),
  topic: z.string().trim().max(160).optional(),
  resourceType: z.enum(['OFFICIAL_INSTALL', 'OFFICIAL_DOCS', 'TUTORIAL', 'AI_TOOL', 'MANUAL_UPLOAD']).optional(),
  stage: z.enum(['VERIFIED', 'PENDING']).optional(),
});

export const bulkImportSchema = z.object({ items: z.array(bulkItemSchema).min(1).max(50) }).strict();

export const discoverSchema = z.object({ folderId: z.string().uuid() }).strict();

export const distillSchema = z
  .object({
    title: z.string().trim().min(2).max(140),
    text: z.string().trim().min(200).max(60_000),
    kind: z.enum(['transcript', 'diagram']),
    folderId: z.string().uuid(),
    originUrl: z.string().trim().max(500).optional(),
  })
  .strict();
