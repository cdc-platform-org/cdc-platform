/**
 * Course Mentor Agent — read an uploaded task answer before it is graded.
 * Exports: readSubmissionFile, MAX_SUBMISSION_TEXT_CHARS.
 *
 * Images go to the grader as vision input; text/code files are read as UTF-8
 * and appended to the typed answer. Everything else (PDF, ZIP, Office files)
 * is refused with UNREADABLE_FILE instead of being graded blind — the old
 * behaviour sent "(see attached image)" and scored a file nobody read.
 * Upload limits and the mimetype allow-list live in routes/courseMentorLearn.ts;
 * the grading call itself lives in taskService.ts.
 */
import { CourseMentorError } from './types';

export const MAX_SUBMISSION_TEXT_CHARS = 16_000;

export interface SubmissionFile { buffer: Buffer; mimetype: string; originalname: string }
export interface SubmissionContent { text?: string; image?: { mimeType: string; data: string } }

function cap(text: string): string {
  return text.length > MAX_SUBMISSION_TEXT_CHARS
    ? `${text.slice(0, MAX_SUBMISSION_TEXT_CHARS)}\n[...file truncated]`
    : text;
}

function unreadable(message: string): CourseMentorError {
  return new CourseMentorError(422, message, 'UNREADABLE_FILE');
}

export async function readSubmissionFile(file: SubmissionFile): Promise<SubmissionContent> {
  const mime = (file.mimetype || '').toLowerCase();

  if (/^image\/(png|jpe?g|webp)$/.test(mime)) {
    return { image: { mimeType: mime, data: file.buffer.toString('base64') } };
  }

  if (mime.startsWith('text/')) {
    const text = file.buffer.toString('utf8');
    // NUL bytes mean a binary file mislabelled as text.
    if (!text.trim() || text.includes('\u0000')) {
      throw unreadable('The attached file is empty or not readable text. Paste your answer as text or upload an image of your work.');
    }
    return { text: cap(`[Attached file: ${file.originalname}]\n${text.trim()}`) };
  }

  throw unreadable(
    'This file type cannot be graded automatically yet. Paste your answer as text, upload a .txt/code file, or upload an image (screenshot or photo) of your work.'
  );
}
