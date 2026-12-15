/**
 * AI-led course - the learner's pitch deck as text: from an uploaded PDF / PPTX, pasted slide text or a public
 * Google Slides link. Only the extracted TEXT is stored (on PitchProject); the file itself is not kept.
 * Exports: MAX_DECK_BYTES, MAX_DECK_CHARS, extractDeckText, saveDeckFromFile, saveDeckFromText, removeDeck.
 *
 * Limits: size and file signature are checked before parsing, then a PDF's page count and a PPTX's slide count and
 * REAL unpacked size (the size a zip declares is the uploader's own number).
 * A scanned deck (no text layer) is not sent to OCR: the learner is asked to paste the slide text instead, so an
 * upload never costs an AI call. A link is read only from docs.google.com/presentation.
 */
import JSZip from 'jszip';
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from '../courseMentorAgent/types';
import { extensionOf, extractTextFromFile, TooManyPagesError } from '../courseMentorAgent/sources/fileExtractors';
import { rewriteShareLink, safeFetch } from '../courseMentorAgent/sources/urlSources';
import { assertAgentCourseAccess } from './access';

export const MAX_DECK_BYTES = 15 * 1024 * 1024;
export const MAX_DECK_CHARS = 20_000;
const MIN_DECK_CHARS = 80;
const MAX_UNPACKED_BYTES = 30 * 1024 * 1024;
const MAX_SLIDES = 80;

const fail = (status: number, code: string, message: string) => new CourseMentorError(status, message, code);

function tidy(text: string): string {
  return text
    .replace(/\u0000/g, '')
    .replace(/--\s*\d+\s+of\s+\d+\s*--/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_DECK_CHARS);
}

/** Inflates one entry chunk by chunk and stops as soon as the total passes the budget. Returns the bytes read. */
function inflatedSize(file: JSZip.JSZipObject, budget: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const stream = (file as unknown as { internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array> }).internalStream('uint8array');
    let size = 0;
    stream
      .on('data', (chunk: Uint8Array) => {
        size += chunk.length;
        if (size > budget) {
          stream.pause();
          reject(fail(413, 'DECK_TOO_BIG', 'The presentation is too large once unpacked.'));
        }
      })
      .on('error', reject)
      .on('end', () => resolve(size))
      .resume();
  });
}

async function assertSafePptx(buffer: Buffer): Promise<void> {
  const zip = await JSZip.loadAsync(buffer);
  const parts = Object.entries(zip.files).filter(([name]) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(name));
  const slides = parts.filter(([name]) => name.startsWith('ppt/slides/')).length;
  if (!slides) throw fail(400, 'DECK_UNREADABLE', 'This file is not a PowerPoint presentation.');
  if (slides > MAX_SLIDES) throw fail(413, 'DECK_TOO_BIG', `A deck may have at most ${MAX_SLIDES} slides.`);
  let budget = MAX_UNPACKED_BYTES;
  for (const [, file] of parts) budget -= await inflatedSize(file, budget);
}

/** Validates the file and returns its slide text, or throws a CourseMentorError the learner can act on. */
export async function extractDeckText(file: { buffer: Buffer; originalname: string; mimetype: string }): Promise<string> {
  const ext = extensionOf(file.originalname);
  if (ext !== 'pdf' && ext !== 'pptx') throw fail(400, 'DECK_TYPE', 'Upload a PDF or PPTX file.');
  if (file.buffer.length > MAX_DECK_BYTES) throw fail(413, 'DECK_TOO_BIG', 'The file is larger than 15 MB.');
  const signature = file.buffer.subarray(0, 4).toString('latin1');
  if (ext === 'pdf' ? signature !== '%PDF' : !signature.startsWith('PK')) throw fail(400, 'DECK_TYPE', 'The file content does not match its extension.');
  let text: string;
  try {
    if (ext === 'pptx') await assertSafePptx(file.buffer);
    text = tidy((await extractTextFromFile(file.buffer, file.originalname, file.mimetype, { ocr: false, maxPages: MAX_SLIDES })).text);
  } catch (err) {
    if (err instanceof CourseMentorError) throw err;
    if (err instanceof TooManyPagesError) throw fail(413, 'DECK_TOO_BIG', `A deck may have at most ${MAX_SLIDES} pages.`);
    console.warn('[pitchDeck] could not parse a deck:', err instanceof Error ? err.message : err);
    throw fail(422, 'DECK_UNREADABLE', 'The file could not be read. Paste the slide text instead.');
  }
  // Slide headings alone ("## Slide 1") are not content: a scanned or image-only deck.
  if (text.replace(/## Slide \d+/g, '').replace(/\s+/g, '').length < MIN_DECK_CHARS) {
    throw fail(422, 'DECK_SCANNED', 'No readable text was found (the slides look like images). Paste the slide text instead.');
  }
  return text;
}

async function store(userId: string, courseId: string, deckText: string | null, deckFileName: string | null) {
  const updated = await prisma.pitchProject.updateMany({
    where: { userId, courseId },
    data: { deckText, deckFileName, deckUpdatedAt: deckText ? new Date() : null },
  });
  if (updated.count === 0) throw fail(409, 'NO_PROJECT', 'Save your startup brief first.');
  return prisma.pitchProject.findUnique({ where: { userId_courseId: { userId, courseId } } });
}

/** Course access plus a saved brief. The upload route runs it BEFORE the file is read into memory. */
export async function assertDeckAllowed(userId: string, courseId: string): Promise<void> {
  await assertAgentCourseAccess(userId, courseId);
  if (!(await prisma.pitchProject.count({ where: { userId, courseId } }))) throw fail(409, 'NO_PROJECT', 'Save your startup brief first.');
}

export async function saveDeckFromFile(userId: string, courseId: string, file: { buffer: Buffer; originalname: string; mimetype: string }) {
  await assertDeckAllowed(userId, courseId);
  return store(userId, courseId, await extractDeckText(file), file.originalname.slice(0, 200));
}

export async function saveDeckFromText(userId: string, courseId: string, input: { text?: string; link?: string }) {
  await assertDeckAllowed(userId, courseId);
  if (input.link) {
    let url: URL;
    try { url = new URL(input.link); } catch { throw fail(400, 'DECK_LINK', 'This is not a link.'); }
    if (url.protocol !== 'https:' || url.hostname !== 'docs.google.com' || !url.pathname.startsWith('/presentation/d/')) {
      throw fail(400, 'DECK_LINK', 'Only a Google Slides link shared with "Anyone with the link" can be read. Otherwise paste the slide text.');
    }
    // The exported file goes through the same limits as an upload (no OCR, same caps).
    let buffer: Buffer;
    try {
      buffer = (await safeFetch(rewriteShareLink(url.href), MAX_DECK_BYTES)).buffer;
    } catch {
      throw fail(422, 'DECK_LINK', 'The presentation could not be read. Check that it is shared, or paste the slide text.');
    }
    // A sign-in page instead of a file: the presentation is not shared.
    if (!buffer.subarray(0, 2).toString('latin1').startsWith('PK')) throw fail(422, 'DECK_LINK', 'The presentation is not shared with "Anyone with the link".');
    const text = await extractDeckText({ buffer, originalname: 'slides.pptx', mimetype: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
    return store(userId, courseId, text, url.href.slice(0, 200));
  }
  const text = tidy(input.text ?? '');
  if (text.length < MIN_DECK_CHARS) throw fail(400, 'DECK_SHORT', 'Paste a bit more of your slides.');
  return store(userId, courseId, text, null);
}

export async function removeDeck(userId: string, courseId: string) {
  await assertAgentCourseAccess(userId, courseId);
  return store(userId, courseId, null, null);
}
