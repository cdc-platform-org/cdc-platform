/**
 * Aia RAG auto-ingestion - the folder a material goes to: <standard subject folder> / <course folder of this tool>.
 * Exports: ensureSourceFolder.
 *
 * The subject folders are the six seeded by migration 20261128190000_knowledge_library (never created here); the course
 * folder is created on the first material of a course and found again by its stable slug (policy.sourceFolderSlug), so
 * the next materials join it even when their own text would classify differently. An admin may rename or move that
 * folder: it is only looked up by slug, never moved back.
 */
import { prisma } from '../../lib/prisma';
import { DEFAULT_FOLDER_SLUG, folderIdBySlug } from '../knowledgeBase/folders';
import { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';
import { sourceFolderSlug, TOOL_LABELS, type SourceTool, type SubjectSlug } from './policy';

// Below "uncategorized" (900) and the Aia hub folders (910+), above the admins' own folders (createFolder caps at 890).
const AUTO_FOLDER_ORDER = 800;

const clip = (text: string, max: number) => text.replace(/\s+/g, ' ').trim().slice(0, max);

export async function ensureSourceFolder(input: { tool: SourceTool; containerId: string; containerTitle: string; subject: SubjectSlug }): Promise<string | null> {
  const slug = sourceFolderSlug(input.tool, input.containerId);
  const existing = await folderIdBySlug(slug);
  if (existing) return existing;

  const label = TOOL_LABELS[input.tool];
  const title = clip(input.containerTitle, 60) || label.en;
  const parentId = (await folderIdBySlug(input.subject)) ?? (await folderIdBySlug(DEFAULT_FOLDER_SLUG));
  try {
    const folder = await prisma.knowledgeFolder.create({
      data: {
        slug,
        nameKa: clip(`${title} · ${label.ka}`, 80),
        nameEn: clip(`${title} · ${label.en}`, 80),
        parentId,
        description: clip(`ავტომატურად შექმნილი: ${label.ka} - „${title}“. მასალა აქ შემოწმებამდე (PENDING) რჩება; აია მას მხოლოდ ადმინის დადასტურების შემდეგ იყენებს.`, 300),
        sortOrder: AUTO_FOLDER_ORDER,
      },
      select: { id: true },
    });
    clearKnowledgeIndex();
    return folder.id;
  } catch (err) {
    // Two materials of a new course processed at the same moment: the other one created the folder first.
    if ((err as { code?: string }).code === 'P2002') return folderIdBySlug(slug);
    throw err;
  }
}
