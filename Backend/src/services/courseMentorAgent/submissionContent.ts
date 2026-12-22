/**
 * Course Mentor Agent — what the grader can actually read from a student's
 * uploaded file.
 * Exports: readSubmissionFile, SubmissionContent, MAX_SUBMISSION_TEXT_CHARS,
 *   SUBMISSION_EXTENSIONS, MAX_ZIP_DOCUMENTS.
 *
 * The format is detected by file extension first (browsers send unreliable
 * mimetypes for code and Office files), mimetype second.
 * - Images (png/jpg/webp): passed to the grading model as vision input.
 * - Documents (pdf, docx, doc, rtf, odt, pptx, odp, xlsx, ods, epub): text via
 *   sources/fileExtractors.ts; scanned PDFs fall back to OCR (ocr.ts).
 * - Text and code (txt, md, csv, json, html, py, js, ...): read as UTF-8 —
 *   HTML stays raw source, because a student's HTML is usually their code.
 * - ZIP: the text, code and document files inside, each labelled with its
 *   path (node_modules, .git, build output and binaries skipped; at most
 *   MAX_ZIP_DOCUMENTS files; never OCR inside a ZIP, to bound cost).
 * Anything with no readable content is refused with 422 UNREADABLE_FILE, so a
 * student is never graded on an empty placeholder. The upload allow-list and
 * size limit live in routes/courseMentorLearn.ts (built from
 * SUBMISSION_EXTENSIONS); the grading prompt is in prompts/tutorPrompts.ts.
 */
import JSZip from 'jszip';
import { AiAgentError } from '../ai/aiAgentService';
import { extractTextFromFile } from './sources/fileExtractors';
import { CourseMentorError } from './types';

export const MAX_SUBMISSION_TEXT_CHARS = 16_000;
export const MAX_ZIP_DOCUMENTS = 30;
const MAX_ZIP_ENTRIES_SCANNED = 2_000;
const MAX_ZIP_TEXT_FILE_BYTES = 512 * 1024;
const MAX_ZIP_DOC_FILE_BYTES = 8 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 40 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp']);
const DOCUMENT_EXTENSIONS = new Set(['pdf', 'docx', 'doc', 'rtf', 'odt', 'pptx', 'odp', 'xlsx', 'ods', 'epub']);
const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'tsv', 'json', 'xml', 'yml', 'yaml', 'toml', 'ini', 'log',
  'html', 'htm', 'css', 'scss', 'sass', 'less', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'vue', 'svelte',
  'py', 'java', 'kt', 'c', 'h', 'cpp', 'hpp', 'cc', 'cs', 'go', 'rs', 'rb', 'php', 'swift', 'dart',
  'sql', 'sh', 'bat', 'ps1', 'r', 'm', 'scala', 'lua', 'pl', 'ipynb', 'gradle', 'properties',
]);
export const SUBMISSION_EXTENSIONS = [...IMAGE_EXTENSIONS, ...DOCUMENT_EXTENSIONS, ...TEXT_EXTENSIONS, 'zip'];

// Used only when the file name has no usable extension.
const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/zip': 'zip', 'application/x-zip-compressed': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/rtf': 'rtf', 'text/rtf': 'rtf',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/vnd.oasis.opendocument.presentation': 'odp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
  'application/epub+zip': 'epub',
  'application/json': 'json',
};

const SKIP_PATH = /(^|\/)(node_modules|\.git|\.idea|\.vscode|dist|build|out|target|bin|obj|__pycache__|\.next|vendor|__MACOSX)\//i;

export interface SubmissionContent {
  // Readable text handed to the grader (already labelled and capped).
  text?: string;
  // Vision input for image submissions.
  image?: { mimeType: string; data: string };
}

function unreadable(): CourseMentorError {
  return new CourseMentorError(
    422,
    'We could not read any text from this file, so it cannot be graded. It may be empty, password-protected or damaged. Upload it again in another format (PDF, Word, text/code, or an image), or type your answer.',
    'UNREADABLE_FILE'
  );
}

function unsupported(ext: string): CourseMentorError {
  return new CourseMentorError(
    422,
    `Files of type "${ext ? `.${ext}` : 'unknown'}" cannot be graded automatically. Accepted: PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, text and code files, ZIP, and images (PNG, JPG, WEBP).`,
    'UNREADABLE_FILE'
  );
}

function cap(text: string): string {
  return text.length > MAX_SUBMISSION_TEXT_CHARS ? `${text.slice(0, MAX_SUBMISSION_TEXT_CHARS)}\n[...file truncated]` : text;
}

function extOf(path: string): string {
  const name = path.toLowerCase().split('/').pop() ?? '';
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1);
}

function detectExt(file: { mimetype: string; originalname: string }): string {
  const ext = extOf(file.originalname);
  if (SUBMISSION_EXTENSIONS.includes(ext)) return ext;
  const mime = (file.mimetype || '').toLowerCase();
  if (MIME_TO_EXT[mime]) return MIME_TO_EXT[mime];
  if (mime.startsWith('text/')) return 'txt';
  return ext;
}

// NUL bytes mean a binary file mislabelled as text.
const looksBinary = (text: string) => text.includes('\u0000');

/** Scanned pages a student submission may send to the OCR model (~0.03 GEL a page); a longer scan is refused as unreadable. */
export const SUBMISSION_OCR_PAGES = 8;

async function readDocument(buffer: Buffer, ext: string, mime: string, ocr: boolean, onOcrPages: ((pages: number) => void) | undefined, azureOnly: boolean): Promise<string> {
  try {
    const res = await extractTextFromFile(buffer, `submission.${ext}`, mime, ocr ? { ocrPageLimit: SUBMISSION_OCR_PAGES, azureOnly } : { ocr: false });
    if (res.ocrPages) onOcrPages?.(res.ocrPages);
    return res.text ?? '';
  } catch (err) {
    if (err instanceof AiAgentError) throw err; // the AI service is down: nothing is wrong with the learner's file
    // Password-protected, DRM'd or corrupt files all land here.
    return '';
  }
}

async function readZip(buffer: Buffer): Promise<string> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw unreadable();
  }
  const entries = Object.values(zip.files)
    .slice(0, MAX_ZIP_ENTRIES_SCANNED)
    .filter((f) => {
      const ext = extOf(f.name);
      return !f.dir && !SKIP_PATH.test(`/${f.name}`) && (TEXT_EXTENSIONS.has(ext) || DOCUMENT_EXTENSIONS.has(ext));
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const parts: string[] = [];
  let inflated = 0;
  let chars = 0;
  for (const entry of entries) {
    if (parts.length >= MAX_ZIP_DOCUMENTS || chars >= MAX_SUBMISSION_TEXT_CHARS) break;
    const ext = extOf(entry.name);
    const isDoc = DOCUMENT_EXTENSIONS.has(ext);
    const limit = isDoc ? MAX_ZIP_DOC_FILE_BYTES : MAX_ZIP_TEXT_FILE_BYTES;
    // Zip-bomb guard: the declared size is checked before inflating, the real
    // size after, plus a running total across the archive.
    const declared = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
    if (declared > limit) continue;
    const data = await entry.async('nodebuffer');
    if (data.length > limit) continue;
    inflated += data.length;
    if (inflated > MAX_ZIP_TOTAL_BYTES) break;

    const text = isDoc ? await readDocument(data, ext, '', false, undefined, true) : data.toString('utf8');
    if (!text.trim() || looksBinary(text)) continue;
    const room = MAX_SUBMISSION_TEXT_CHARS - chars;
    const body = text.length > room ? `${text.slice(0, room)}\n[...file truncated]` : text;
    parts.push(`--- ${entry.name} ---\n${body}`);
    chars += body.length;
  }
  return parts.join('\n\n');
}

/** azureOnly: a scanned page of a company's employee is never sent to Gemini (companyCourse.ts). A caller that leaves it out gets the strict rule. */
export async function readSubmissionFile(file: { buffer: Buffer; mimetype: string; originalname: string }, onOcrPages?: (pages: number) => void, azureOnly = true): Promise<SubmissionContent> {
  const ext = detectExt(file);
  const mime = (file.mimetype || '').toLowerCase();

  if (IMAGE_EXTENSIONS.has(ext)) {
    const imageMime = /^image\/(png|jpe?g|webp)$/.test(mime) ? mime : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`;
    return { image: { mimeType: imageMime, data: file.buffer.toString('base64') } };
  }

  let text: string;
  if (ext === 'zip') {
    text = await readZip(file.buffer);
  } else if (DOCUMENT_EXTENSIONS.has(ext)) {
    text = await readDocument(file.buffer, ext, mime, true, onOcrPages, azureOnly);
  } else if (TEXT_EXTENSIONS.has(ext)) {
    text = file.buffer.toString('utf8');
    if (looksBinary(text)) throw unreadable();
  } else {
    throw unsupported(ext);
  }

  if (!text.trim()) throw unreadable();
  return { text: cap(`[Attached file: ${file.originalname}]\n${text.trim()}`) };
}
