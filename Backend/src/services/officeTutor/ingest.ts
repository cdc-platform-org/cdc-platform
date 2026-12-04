/**
 * Office Tutor knowledge refresh. Fetches openly licensed Microsoft documentation, cleans it,
 * splits it into chunks and (only when the platform embedding deployment is configured) embeds them.
 *
 * Source today: MicrosoftDocs/VBA-Docs on GitHub, licensed CC BY 4.0 — one page per Excel worksheet
 * function (api/Excel.WorksheetFunction.<Name>.md, ~340 pages). Each doc keeps the public
 * learn.microsoft.com URL for citations, with the attribution "Microsoft, CC BY 4.0".
 * No openly licensed end-user help for Word/PowerPoint was found, so those apps rely on the lessons,
 * the curated answers and the model; support.microsoft.com is NOT copied (its terms do not allow it).
 *
 * Triggers: admin "Update now" (routes/admin/adminOfficeTutor.ts), CLI scripts/officeTutorIngest.ts,
 * cron endpoint POST /api/cron/refresh-office-tutor-knowledge (monthly; not scheduled anywhere yet).
 * Only one run at a time; unchanged pages (same contentHash) are skipped, so a monthly run is cheap.
 */
import crypto from 'crypto';
import { prisma } from '../../lib/prisma';
import { splitIntoChunks } from '../knowledgeBase/chunking';
import { embedTexts, isEmbeddingConfigured } from '../courseMentorAgent/embeddings';
import { AZURE_OPENAI_EMBEDDING_DEPLOYMENT } from '../../utils/env';
import { clearOfficeTutorIndex } from './retrieval';

export const VBA_DOCS_SOURCE = 'MicrosoftDocs/VBA-Docs';
const TREE_URL = 'https://api.github.com/repos/MicrosoftDocs/VBA-Docs/git/trees/main?recursive=1';
const RAW_BASE = 'https://raw.githubusercontent.com/MicrosoftDocs/VBA-Docs/main/';
const FUNCTION_PATH = /^api\/Excel\.WorksheetFunction\.([A-Za-z0-9_]+)\.md$/;
/** A run older than this is considered dead (process restarted mid-run) and no longer blocks a new one. */
const STALE_RUN_MS = 60 * 60_000;
const FETCH_CONCURRENCY = 6;
const MAX_DOCS_PER_RUN = 1000;

export type FetchText = (url: string) => Promise<string>;

/** Default fetcher: only the two GitHub hosts above, 20 s timeout, size cap. */
export const defaultFetchText: FetchText = async (url) => {
  const host = new URL(url).hostname;
  if (host !== 'api.github.com' && host !== 'raw.githubusercontent.com') throw new Error(`host not allowed: ${host}`);
  const res = await fetch(url, { headers: { 'User-Agent': 'cdc-office-tutor-ingest', Accept: '*/*' }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const text = await res.text();
  // The repo's file tree is ~5 MB of JSON; a single page is a few KB. Anything far bigger is refused, not cut
  // (a cut JSON would fail to parse anyway).
  if (text.length > 20_000_000) throw new Error(`response too large: ${url}`);
  return text;
};

export interface SourceDoc {
  sourceUrl: string;
  title: string;
  app: 'excel' | 'word' | 'powerpoint' | 'other';
  text: string;
}

/**
 * Markdown page → plain text for the tutor. Drops front matter, include directives, VBA code
 * samples (a learner in Excel for the web cannot use them) and the "Support and feedback" footer;
 * keeps links' text, tables as "a | b" lines.
 */
export function cleanVbaDoc(md: string, functionName: string): string {
  let s = md.replace(/^---[\s\S]*?\n---\s*\n/, '');
  s = s.replace(/```[\s\S]*?```/g, ' ');
  s = s.replace(/^\[!include[^\n]*$/gim, '');
  s = s.replace(/^##\s*(Example|Support and feedback)[\s\S]*?(?=^##\s|$(?![\s\S]))/gim, '');
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/^\|?\s*:?-{2,}[-|: ]*$/gm, '');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/\*\*|__|`/g, '');
  s = s.replace(/(^|[^\w])_([^_\r\n]+)_(?=[^\w]|$)/g, '$1$2');
  // VBA object-model lines ("expression A variable that represents...") mean nothing to a learner in the browser.
  s = s.replace(/^\s*expression[ .].*$/gim, '');
  s = s.replace(/^#+\s*/gm, '');
  s = s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  // Lead with the worksheet name a learner types ("VLOOKUP"), not the VBA member name.
  return `Excel function ${functionName.toUpperCase()} (WorksheetFunction.${functionName}).\n\n${s}`;
}

export async function listVbaExcelFunctions(fetchText: FetchText): Promise<string[]> {
  const tree = JSON.parse(await fetchText(TREE_URL)) as { tree?: Array<{ path?: string; type?: string }> };
  return (tree.tree ?? [])
    .filter((n) => n.type === 'blob' && n.path && FUNCTION_PATH.test(n.path))
    .map((n) => n.path as string)
    .sort()
    .slice(0, MAX_DOCS_PER_RUN);
}

export function vbaDocFromPath(path: string, md: string): SourceDoc {
  const name = (FUNCTION_PATH.exec(path) ?? [])[1] ?? path;
  return {
    sourceUrl: `https://learn.microsoft.com/office/vba/api/excel.worksheetfunction.${name.toLowerCase()}`,
    title: `Excel: ${name.toUpperCase()}`,
    app: 'excel',
    text: cleanVbaDoc(md, name),
  };
}

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    }),
  );
  return out;
}

export class IngestBusyError extends Error {
  status = 409;
  constructor() {
    super('A knowledge update is already running.');
  }
}

/**
 * Creates the run row, or throws IngestBusyError when another run is still active. Runs left 'running'
 * by a restarted process are closed as failed first; the check + insert hold an advisory lock so an
 * admin click and the cron call at the same moment cannot both start.
 */
export async function startIngestRun(trigger: 'admin' | 'cli' | 'cron'): Promise<string> {
  const staleBefore = new Date(Date.now() - STALE_RUN_MS);
  await prisma.officeTutorIngestRun.updateMany({
    where: { status: 'running', startedAt: { lte: staleBefore } },
    data: { status: 'failed', error: 'stopped (process restarted or timed out)', finishedAt: new Date() },
  });
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('office-tutor:ingest'))`;
    const busy = await tx.officeTutorIngestRun.findFirst({ where: { status: 'running' }, select: { id: true } });
    if (busy) throw new IngestBusyError();
    const run = await tx.officeTutorIngestRun.create({ data: { trigger } });
    return run.id;
  });
}

export interface IngestSummary {
  runId: string;
  docsSeen: number;
  docsChanged: number;
  chunksEmbedded: number;
  embeddingsConfigured: boolean;
  failed: number;
}

/** Runs one refresh for an already created run row; marks it ok/failed. */
export async function runIngest(runId: string, fetchText: FetchText = defaultFetchText): Promise<IngestSummary> {
  const embed = isEmbeddingConfigured();
  let docsSeen = 0;
  let docsChanged = 0;
  let chunksEmbedded = 0;
  let failed = 0;
  try {
    const paths = await listVbaExcelFunctions(fetchText);
    const existing = new Map(
      (await prisma.officeTutorDoc.findMany({ where: { source: VBA_DOCS_SOURCE }, select: { id: true, sourceUrl: true, contentHash: true } })).map((d) => [d.sourceUrl, d]),
    );
    // One bad page (fetch, DB write) never aborts the others: a rejected worker would leave the rest
    // running after the run row was already closed.
    await mapLimited(paths, FETCH_CONCURRENCY, (path) => ingestOne(path).catch(() => void failed++));
    async function ingestOne(path: string): Promise<void> {
      let doc: SourceDoc;
      try {
        doc = vbaDocFromPath(path, await fetchText(RAW_BASE + path));
      } catch {
        failed++;
        return;
      }
      docsSeen++;
      const hash = sha256(doc.text);
      const prev = existing.get(doc.sourceUrl);
      // Unchanged text: keep it, unless embeddings were switched on since and this doc has none yet.
      if (prev && prev.contentHash === hash) {
        if (!embed) return;
        const missing = await prisma.officeTutorChunk.count({ where: { docId: prev.id, embedding: { isEmpty: true } } });
        if (!missing) return;
      }
      const pieces = splitIntoChunks(doc.text);
      let vectors: number[][] = [];
      if (embed && pieces.length) {
        try {
          vectors = await embedTexts(pieces);
          chunksEmbedded += vectors.length;
        } catch {
          vectors = []; // keyword search still works; the next run retries the vectors
        }
      }
      await prisma.$transaction(async (tx) => {
        const saved = await tx.officeTutorDoc.upsert({
          where: { sourceUrl: doc.sourceUrl },
          create: { source: VBA_DOCS_SOURCE, sourceUrl: doc.sourceUrl, app: doc.app, title: doc.title, license: 'CC BY 4.0 (Microsoft)', contentHash: hash, chunkCount: pieces.length },
          update: { title: doc.title, app: doc.app, contentHash: hash, chunkCount: pieces.length, fetchedAt: new Date() },
        });
        await tx.officeTutorChunk.deleteMany({ where: { docId: saved.id } });
        await tx.officeTutorChunk.createMany({
          data: pieces.map((text, position) => ({
            docId: saved.id,
            position,
            text,
            embedding: vectors[position] ?? [],
            embeddingModel: vectors[position] ? AZURE_OPENAI_EMBEDDING_DEPLOYMENT : null,
          })),
        });
      });
      docsChanged++;
    }
    // Nothing usable (e.g. GitHub blocked every request) is a failed run, not an "ok" one.
    const status = docsSeen === 0 || failed > paths.length / 2 ? 'failed' : 'ok';
    await prisma.officeTutorIngestRun.update({
      where: { id: runId },
      data: { status, docsSeen, docsChanged, chunksEmbedded, finishedAt: new Date(), error: failed ? `${failed} of ${paths.length} page(s) failed` : null },
    });
  } catch (err) {
    await prisma.officeTutorIngestRun.update({
      where: { id: runId },
      data: { status: 'failed', docsSeen, docsChanged, chunksEmbedded, finishedAt: new Date(), error: String(err instanceof Error ? err.message : err).slice(0, 500) },
    });
    throw err;
  } finally {
    clearOfficeTutorIndex();
  }
  return { runId, docsSeen, docsChanged, chunksEmbedded, embeddingsConfigured: embed, failed };
}

export async function listIngestRuns(take = 10) {
  return prisma.officeTutorIngestRun.findMany({ orderBy: { startedAt: 'desc' }, take });
}
