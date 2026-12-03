/**
 * Editing a children's book after it is finished (FINAL_READY / COMPLETED): title, dedication,
 * the short introduction (blurb) and any page's text. No AI is called here, so these edits are free.
 * Exports: FINISHED_EDITABLE_STATUSES, MAX_NARRATION_REFRESH_PAGES_PER_DAY, applyFinishedBookEdits,
 * BookEditError, staleNarrationPages, claimNarrationRefresh.
 * Route: routes/childrensBookEdit.ts. Pre-payment text edits stay in routes/childrensBook.ts.
 */
import { prisma } from '../../lib/prisma';
import { validateStoryTextEdits } from './bookStoryTextService';
import type { FinishedBookContentInput } from '../../schemas/childrensBookEditSchemas';
import type { BookExtras } from './bookExtrasService';

// Revision states are excluded: a page is being redrawn from the current
// text right then, so the text must not move under it.
export const FINISHED_EDITABLE_STATUSES = ['FINAL_READY', 'COMPLETED'] as const;

// Re-narrating edited pages is free for the parent but bills Azure Speech,
// so it is capped per book per (UTC) day. 40 pages = two full 20-page books.
export const MAX_NARRATION_REFRESH_PAGES_PER_DAY = 40;

// What an edit leaves behind in storyPlan.extras (JSON, so no migration):
//   textEditedAt[page] — when that page's words last changed; narration
//     recorded before it is outdated (see staleNarrationPages);
//   contentEditedAt — when anything in the book last changed; an animated
//     video rendered before it is outdated (compared on the frontend);
//   narrationRefresh — the daily re-narration counter.
export interface BookEditExtras extends BookExtras {
  textEditedAt?: Record<string, string>;
  contentEditedAt?: string;
  narrationRefresh?: { day: string; pages: number };
}

export class BookEditError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

type EditableBook = {
  id: string;
  title: string;
  status: string;
  pdfStatus: string;
  storyPlan: unknown;
  characterConfig: unknown;
  pages: Array<{ id: string; pageNumber: number; storyText: string | null }>;
};

export async function applyFinishedBookEdits(book: EditableBook, input: FinishedBookContentInput, now = new Date()): Promise<void> {
  if (!(FINISHED_EDITABLE_STATUSES as readonly string[]).includes(book.status)) {
    throw new BookEditError(400, `The book cannot be edited from status ${book.status}.`);
  }
  // The PDF being written right now would finish in the old text and still
  // be marked CURRENT; the editor retries in a moment.
  if (book.pdfStatus === 'GENERATING') throw new BookEditError(409, 'The PDF is being created right now. Try again in a moment.', 'PDF_GENERATING');

  let pageEdits: Array<{ pageNumber: number; storyText: string }> = [];
  if (input.pages) {
    const parsed = validateStoryTextEdits(input.pages, book.pages.map((p) => p.pageNumber));
    if (!parsed.ok) throw new BookEditError(400, parsed.message);
    // Only pages whose words really changed count as edited (autosave may
    // resend unchanged pages), so their narration is not marked outdated.
    const current = new Map(book.pages.map((p) => [p.pageNumber, (p.storyText ?? '').trim()]));
    pageEdits = parsed.value.filter((e) => current.get(e.pageNumber) !== e.storyText);
  }

  const extras = ((((book.storyPlan ?? {}) as Record<string, unknown>).extras ?? {}) as BookEditExtras);
  const config = ((book.characterConfig ?? {}) as Record<string, unknown>);
  const nextDedication = input.dedication === undefined ? undefined : (input.dedication?.trim() || null);
  const titleChanged = input.title !== undefined && input.title !== book.title;
  const dedicationChanged = nextDedication !== undefined && nextDedication !== ((config.dedication as string | null | undefined) ?? null);
  const blurbChanged = input.blurb !== undefined && input.blurb !== extras.blurb;
  if (!titleChanged && !dedicationChanged && !blurbChanged && pageEdits.length === 0) return;

  const stamp = now.toISOString();
  const byPage = new Map(pageEdits.map((e) => [e.pageNumber, e.storyText]));

  await prisma.$transaction(async (tx) => {
    // Re-read storyPlan here so a background writer (cover, share token,
    // blurb right after the book finished) is not overwritten by a stale copy.
    const latest = await tx.bookProject.findUnique({ where: { id: book.id }, select: { storyPlan: true } });
    const plan = ((latest?.storyPlan ?? book.storyPlan ?? {}) as Record<string, unknown>);
    const latestExtras = ((plan.extras ?? {}) as BookEditExtras);
    const planPages = Array.isArray(plan.pages) ? (plan.pages as Array<Record<string, unknown>>) : null;
    const textEditedAt = { ...(latestExtras.textEditedAt ?? {}) };
    for (const e of pageEdits) textEditedAt[String(e.pageNumber)] = stamp;
    // Claim against a concurrent PDF build that started after we read the book.
    const claimed = await tx.bookProject.updateMany({
      where: { id: book.id, status: { in: [...FINISHED_EDITABLE_STATUSES] }, pdfStatus: { not: 'GENERATING' } },
      data: {
        ...(titleChanged ? { title: input.title } : {}),
        ...(dedicationChanged ? { characterConfig: { ...config, dedication: nextDedication } as any } : {}),
        storyPlan: {
          ...plan,
          ...(planPages ? { pages: planPages.map((pp) => (byPage.has(pp.pageNumber as number) ? { ...pp, storyText: byPage.get(pp.pageNumber as number) } : pp)) } : {}),
          extras: { ...latestExtras, ...(blurbChanged ? { blurb: input.blurb } : {}), textEditedAt, contentEditedAt: stamp },
        } as any,
      },
    });
    if (claimed.count !== 1) throw new BookEditError(409, 'The book changed in the meantime. Try again in a moment.', 'PDF_GENERATING');
    // A stored PDF no longer matches; NONE / FAILED / STALE stay as they are.
    await tx.bookProject.updateMany({ where: { id: book.id, pdfStatus: 'CURRENT' }, data: { pdfStatus: 'STALE' } });
    for (const page of book.pages) {
      if (byPage.has(page.pageNumber)) await tx.bookPage.update({ where: { id: page.id }, data: { storyText: byPage.get(page.pageNumber)! } });
    }
  });
}

// Pages whose newest READY narration was recorded before the page's words
// last changed. A page with no narration at all is "missing", not stale —
// audio/generate already fills those in.
export function staleNarrationPages(
  storyPlan: unknown,
  artifacts: Array<{ pageNumber: number; status: string; revisionVersion: number; updatedAt: Date }>,
): number[] {
  const edited = (((storyPlan ?? {}) as Record<string, unknown>).extras as BookEditExtras | undefined)?.textEditedAt ?? {};
  const stale: number[] = [];
  for (const [page, at] of Object.entries(edited)) {
    const pageNumber = Number(page);
    const newest = artifacts
      .filter((a) => a.pageNumber === pageNumber && a.status === 'READY')
      .sort((a, b) => b.revisionVersion - a.revisionVersion)[0];
    if (newest && newest.updatedAt.getTime() < new Date(at).getTime()) stale.push(pageNumber);
  }
  return stale.sort((a, b) => a - b);
}

// Counts `pages` re-narrations against today's cap. Returns false (and
// counts nothing) when they would go over it. Read-modify-write of JSON:
// two parallel requests could each pass once, which only lets a handful of
// extra pages through — acceptable for a cost cap, not for money.
export async function claimNarrationRefresh(bookId: string, pages: number, now = new Date()): Promise<boolean> {
  const fresh = await prisma.bookProject.findUnique({ where: { id: bookId }, select: { storyPlan: true } });
  const plan = ((fresh?.storyPlan ?? {}) as Record<string, unknown>);
  const extras = ((plan.extras ?? {}) as BookEditExtras);
  const day = now.toISOString().slice(0, 10);
  const used = extras.narrationRefresh?.day === day ? extras.narrationRefresh.pages : 0;
  if (used + pages > MAX_NARRATION_REFRESH_PAGES_PER_DAY) return false;
  await prisma.bookProject.update({
    where: { id: bookId },
    data: { storyPlan: { ...plan, extras: { ...extras, narrationRefresh: { day, pages: used + pages } } } as any },
  });
  return true;
}
