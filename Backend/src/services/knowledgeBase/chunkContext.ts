/**
 * Knowledge base - the context a retrieval chunk carries ("contextual retrieval"), pure, no I/O.
 * Exports: CONTEXT_VERSION, ContextFolder, ContextSource, documentLabel, chunkContext, contextWords, contextualEmbeddingInput, embeddingTag.
 *
 * A ~1000-character chunk cut out of a long document often no longer names its subject ("Click Frame, then drag ...").
 * Following Anthropic's contextual retrieval, each chunk is searched together with a short context: the title of its
 * document and the folder path it sits in (Georgian and English folder names). That context is used twice:
 *  - vector arm: the text sent to the embedding deployment is the context line + the chunk (embeddingIndex.ts);
 *  - keyword arm: the context's words are matched with half weight (hybridSearch.ts, knowledgeIndex.ts).
 * The context is built deterministically from the document's metadata, not written by a model per chunk: no AI cost
 * per upload, and the same document always gets the same context. The stored chunk text itself never changes, so
 * excerpts shown to Aia and to students stay the author's words.
 * CONTEXT_VERSION is part of the tag stored in cdc_knowledge_chunks.embeddingModel: changing how the context is built
 * makes every older vector "pending" again, and the reindex re-embeds it (old vectors keep serving until then).
 */

/** Bump when chunkContext's output changes: every stored vector becomes pending and is re-embedded by the reindex. */
export const CONTEXT_VERSION = 'ctx1';

const MAX_CONTEXT_CHARS = 300;

export interface ContextFolder {
  nameKa: string;
  nameEn: string;
  parent?: { nameKa: string; nameEn: string } | null;
}

export interface ContextSource {
  title: string | null;
  sourceFilename: string;
  folder: ContextFolder | null;
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The name a document is known by: its title, else its file name without the folder prefix and the extension
 * ("startup-english/01-elevator-pitch.md" -> "01 elevator pitch"). Hub entries (aia-hub/<id>) have no meaningful
 * file name, so without a title they get none.
 */
export function documentLabel(source: Pick<ContextSource, 'title' | 'sourceFilename'>): string {
  const title = clean(source.title ?? '');
  if (title) return title;
  if (source.sourceFilename.startsWith('aia-hub/')) return '';
  const base = source.sourceFilename.split('/').pop() ?? '';
  return clean(base.replace(/\.[a-z0-9]{1,5}$/i, '').replace(/[-_]+/g, ' '));
}

function folderPath(folder: ContextFolder | null): string {
  if (!folder) return '';
  const names = (pick: 'nameKa' | 'nameEn') => [folder.parent?.[pick], folder[pick]].map((name) => clean(name ?? '')).filter(Boolean).join(' › ');
  const ka = names('nameKa');
  const en = names('nameEn');
  return en && en !== ka ? `${ka} (${en})` : ka;
}

/** One line: "Document: <title> · Folder: <parent> › <folder> (<English path>)", or '' when nothing is known. */
export function chunkContext(source: ContextSource): string {
  const parts: string[] = [];
  const label = documentLabel(source);
  const path = folderPath(source.folder);
  if (label) parts.push(`Document: ${label}`);
  if (path) parts.push(`Folder: ${path}`);
  return parts.join(' · ').slice(0, MAX_CONTEXT_CHARS);
}

/** The words of the context without its labels (the keyword arm's context: title + every folder name, Georgian and English). */
export function contextWords(source: ContextSource): string {
  const folder = source.folder;
  return [documentLabel(source), folder?.parent?.nameKa, folder?.parent?.nameEn, folder?.nameKa, folder?.nameEn].map((part) => clean(part ?? '')).filter(Boolean).join(' ');
}

/** The text that is embedded for a chunk: its context line, a blank line, the chunk. */
export function contextualEmbeddingInput(context: string, content: string): string {
  return context ? `${context}\n\n${content}` : content;
}

/** What cdc_knowledge_chunks.embeddingModel holds: the deployment AND the context version that produced the vector. */
export function embeddingTag(deployment: string): string {
  return `${deployment}#${CONTEXT_VERSION}`;
}
