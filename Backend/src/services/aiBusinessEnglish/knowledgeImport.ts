/**
 * "AI Business English for Startups" - putting the study notes into the platform knowledge library (RAG).
 * Exports: ImportOptions, ImportReport, defaultLinkCheck, importKnowledgeNotes.
 *
 * Goes through the SAME door an admin upload uses (knowledgeBase/documents.createDocumentRows + indexDocument): the notes become PUBLISHED +
 * PUBLIC documents in the "business-office" folder, so Aia and the AI teacher can ground answers in them. Safe to re-run:
 *  - a note that already exists is left alone (an admin may have edited it in the library); `overwrite` replaces it on purpose;
 *  - the source link of a note is stored as its sourceUrl ONLY if its host is on the official allow-list, and `verifiedAt` is set ONLY when the
 *    page really answered HTTP 200 over the curator's guarded fetch during this run - a link that does not answer stays unverified;
 *  - nothing is written without `apply` (dry run by default).
 * Vectors are not created here (no model call): the admin "reindex" button or the cron embeds the new chunks.
 */
import { prisma } from '../../lib/prisma';
import { KNOWLEDGE_NOTES, noteFilename } from '../../data/aiBusinessEnglish/knowledgeNotes';
import { createDocumentRows, folderIdBySlug, indexDocument } from '../knowledgeBase';
import { fetchPublicPage } from '../knowledgeCurator/curatorFetch';
import { isOfficialUrl } from '../knowledgeCurator/sourceRegistry';

export interface ImportOptions {
  apply: boolean;
  /** Replace notes that already exist in the library (default: leave them). */
  overwrite?: boolean;
  /** Check each note's source link (network). Default true; tests inject `checkLink`. */
  verifyLinks?: boolean;
  checkLink?: (url: string) => Promise<boolean>;
  now?: Date;
  log?: (message: string) => void;
}

export interface ImportReport {
  created: string[];
  replaced: string[];
  skipped: string[];
  /** Notes whose source link did not answer 200 (stored without verifiedAt). */
  unverified: string[];
}

export const defaultLinkCheck = async (url: string): Promise<boolean> => {
  try {
    return (await fetchPublicPage(url, { mode: 'status' })).status === 200;
  } catch {
    return false;
  }
};

export async function importKnowledgeNotes(opts: ImportOptions): Promise<ImportReport> {
  const log = opts.log ?? (() => undefined);
  const now = opts.now ?? new Date();
  const check = opts.checkLink ?? defaultLinkCheck;
  const report: ImportReport = { created: [], replaced: [], skipped: [], unverified: [] };
  const folderId = await folderIdBySlug('business-office');

  for (const note of KNOWLEDGE_NOTES) {
    if (note.sourceUrl && !isOfficialUrl(note.sourceUrl)) throw new Error(`Note ${note.slug}: the source host is not on the official allow-list (${note.sourceUrl}).`);
    const sourceFilename = noteFilename(note);
    const exists = (await prisma.cdcKnowledgeDocument.count({ where: { sourceFilename } })) > 0;
    if (exists && !opts.overwrite) {
      report.skipped.push(sourceFilename);
      log(`skip   ${sourceFilename} (already in the library)`);
      continue;
    }
    const verified = note.sourceUrl && opts.verifyLinks !== false ? await check(note.sourceUrl) : false;
    if (note.sourceUrl && !verified) report.unverified.push(sourceFilename);
    log(`${exists ? 'replace' : 'create '} ${sourceFilename}${note.sourceUrl ? (verified ? ' (source verified)' : ' (source NOT verified)') : ' (no external source)'}`);
    (exists ? report.replaced : report.created).push(sourceFilename);
    if (!opts.apply) continue;

    await createDocumentRows({
      sourceFilename,
      chunks: [note.body],
      folderId,
      status: 'PUBLISHED',
      visibility: 'PUBLIC',
      resourceType: 'TUTORIAL',
      createdBy: 'ADMIN',
      title: note.title,
      sourceUrl: note.sourceUrl,
      sourceDomain: note.sourceUrl ? new URL(note.sourceUrl).hostname : null,
      verifiedAt: verified ? now : null,
      freshnessCheckedAt: note.sourceUrl && opts.verifyLinks !== false ? now : null,
    });
    await indexDocument(sourceFilename, { embed: false });
  }
  return report;
}
