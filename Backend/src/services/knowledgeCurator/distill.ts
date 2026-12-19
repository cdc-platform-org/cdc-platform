/**
 * Knowledge curator - turning a source into an original Georgian note (one model call, a second one with a correction) and the
 * admin's "transcript / diagram -> note" flow.
 * Exports: DistillDeps, DistillOutcome, TranscriptInput, defaultAskModel, distillSource, distillTranscript, TRANSCRIPT_MIN_CHARS,
 *          TRANSCRIPT_MAX_CHARS.
 *
 * distillSource() is shared by discovery.ts, bulkImport.ts and the freshness check (a changed llms.txt / .md source). The model is
 * Azure OpenAI only (azureOnly), as for every curator note; the note must pass distillPrompt.distilledProblems or it is not written.
 * distillTranscript(): an admin pastes the transcript of an authoritative video (or the description of a diagram) - the video itself
 * is never fetched, published or linked. Its address, if given, is stored only as the note's admin-only origin (sourceUrl): it is
 * the identity for versions (a second transcript of the same video replaces the first) and is never shown to learners. The note
 * starts PENDING (createdBy ADMIN: the admin vouches for the source, so verifying it needs no link check).
 */
import { callTextModel } from '../ai/aiAgentService';
import { isAzureOpenAiConfigured } from '../ai/azureOpenAiService';
import { parseModelJson } from '../aiaDemo/prompts';
import { canonicalKeyFor, contentHashOf } from '../knowledgeBase/canonical';
import { KnowledgeLibraryError } from '../knowledgeBase/errors';
import { scrubPersonalData } from '../knowledgeBase/textTerms';
import { VersionOutcome, writeVersionedDocument } from '../knowledgeBase/versioning';
import { DistillKind, DistilledNote, distillPrompt, distilledNoteSchema, distilledProblems, renderDistilledNote } from './distillPrompt';
import { hash8, loadFolderIndex } from './ingestTargets';
import { domainOf } from './urlGuard';

export const TRANSCRIPT_MIN_CHARS = 200;
export const TRANSCRIPT_MAX_CHARS = 60_000;

export interface DistillDeps {
  askModel?: (prompt: string) => Promise<string>;
  aiConfigured?: () => boolean;
}

export type DistillOutcome = { note: DistilledNote; content: string } | { note: null; reason: string };

export const defaultAskModel = (prompt: string): Promise<string> => callTextModel(prompt, 0.2, undefined, { maxOutputTokens: 1800, timeoutMs: 45_000, azureOnly: true });

export async function distillSource(input: { name: string; kind: DistillKind; sourceText: string; folderSlugs: readonly string[] }, deps: DistillDeps = {}): Promise<DistillOutcome> {
  const askModel = deps.askModel ?? defaultAskModel;
  let correction: string | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let raw: unknown;
    try {
      raw = parseModelJson(await askModel(distillPrompt({ ...input, correction })));
    } catch (err) {
      if (err instanceof SyntaxError) {
        correction = 'it was not valid JSON';
        continue;
      }
      return { note: null, reason: `The model call failed (${err instanceof Error ? err.message.slice(0, 120) : 'unknown'}).` };
    }
    const parsed = distilledNoteSchema.safeParse(raw);
    if (!parsed.success) {
      correction = 'it did not match the required JSON shape';
      continue;
    }
    if (!parsed.data.usable) return { note: null, reason: parsed.data.reason ?? 'The model judged the source unusable.' };
    const problems = distilledProblems(parsed.data, input.sourceText);
    if (problems.length > 0) {
      correction = problems.join('; ');
      continue;
    }
    return { note: parsed.data, content: renderDistilledNote(parsed.data) };
  }
  return { note: null, reason: `The note did not pass the checks (${correction ?? 'unknown'}).` };
}

export interface TranscriptInput {
  title: string;
  text: string;
  kind: 'transcript' | 'diagram';
  folderId: string;
  /** Admin-only origin (a video page, a diagram's page): never fetched, never shown to learners. */
  originUrl?: string | null;
}

/** Strict: https, no credentials, a host name - stored only, but it must still be a real address, not a script or a local path. */
function cleanOrigin(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new KnowledgeLibraryError('ORIGIN_URL', 'The origin address is not a valid https link.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || raw.length > 500) throw new KnowledgeLibraryError('ORIGIN_URL', 'The origin address must be a plain https link.');
  return url.href;
}

export async function distillTranscript(input: TranscriptInput, deps: DistillDeps = {}): Promise<VersionOutcome & { title: string }> {
  if (!(deps.aiConfigured ?? isAzureOpenAiConfigured)()) throw new KnowledgeLibraryError('AI_NOT_CONFIGURED', 'Azure OpenAI is not configured, so notes cannot be distilled.', 501);
  const text = input.text.trim();
  if (text.length < TRANSCRIPT_MIN_CHARS || text.length > TRANSCRIPT_MAX_CHARS) throw new KnowledgeLibraryError('TEXT_LENGTH', `The text must be ${TRANSCRIPT_MIN_CHARS}-${TRANSCRIPT_MAX_CHARS} characters.`);
  const folders = await loadFolderIndex();
  const folder = folders.resolve({ folderId: input.folderId });
  if (!folder) throw new KnowledgeLibraryError('FOLDER_NOT_FOUND', 'Choose a knowledge folder (not one of Aia\'s hub folders).', 404);
  const originUrl = cleanOrigin(input.originUrl);
  const name = scrubPersonalData(input.title, 140);
  if (!name) throw new KnowledgeLibraryError('TITLE', 'A title is required.');

  // A transcript may carry personal data of the people in the video. E-mail addresses and phone numbers are removed before the model
  // sees it; names cannot be removed reliably, so the prompt forbids naming people, @handles are refused, and every note waits as
  // PENDING until a human has read it.
  const sourceText = scrubPersonalData(text, TRANSCRIPT_MAX_CHARS);
  const distilled = await distillSource({ name, kind: input.kind, sourceText, folderSlugs: folders.slugs }, deps);
  if (!distilled.note) throw new KnowledgeLibraryError('NOT_DISTILLED', distilled.reason, 422);

  const canonicalKey = canonicalKeyFor({ originUrl, folderSlug: folder.slug, topic: name });
  const written = await writeVersionedDocument({
    sourceFilename: `distilled--${hash8(canonicalKey)}.md`,
    canonicalKey,
    chunks: [distilled.content],
    folderId: folder.id,
    status: 'DRAFT', // PENDING: a human reads it before Aia may use it
    visibility: 'PUBLIC',
    resourceType: 'TUTORIAL',
    createdBy: 'ADMIN',
    title: distilled.note.title,
    sourceUrl: originUrl,
    sourceDomain: originUrl ? domainOf(originUrl) : null,
    originContentHash: contentHashOf([sourceText]),
  });
  return { ...written, title: distilled.note.title };
}
