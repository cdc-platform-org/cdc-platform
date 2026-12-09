/**
 * "My startup context" for the English voice practice: idea/product, target customer and goal (investor, client, partner), plus an
 * optional light file (.txt, .md, .docx). Kept ONLY in this browser (localStorage); the server gets one short compact text per request.
 * Cost guards: the file is limited to 150 KB, a .docx is read with the browser's own DecompressionStream (no library), at most
 * FILE_TEXT_MAX characters are kept, and compactStartup() cuts everything to SENT_MAX (the server enforces the same cap).
 * Exports: StartupContext, EMPTY_STARTUP, loadStartup, saveStartup, compactStartup, readStartupFile, StartupFileError, limits.
 */
export type StartupGoal = '' | 'INVESTOR' | 'CLIENT' | 'PARTNER';
export interface StartupContext { idea: string; customer: string; goal: StartupGoal; fileName: string; fileText: string }
export const EMPTY_STARTUP: StartupContext = { idea: '', customer: '', goal: '', fileName: '', fileText: '' };

export const IDEA_MAX = 300;
export const CUSTOMER_MAX = 200;
export const FILE_BYTES_MAX = 150 * 1024;
export const FILE_TEXT_MAX = 3000;
export const SENT_MAX = 900;
const KEY = 'cdc.englishVoice.startup.v1';
const DOCX_XML_MAX = 2 * 1024 * 1024; // decompressed word/document.xml: a guard against zip bombs

export class StartupFileError extends Error {
  readonly code: 'TYPE' | 'TOO_BIG' | 'EMPTY' | 'UNREADABLE';
  constructor(code: 'TYPE' | 'TOO_BIG' | 'EMPTY' | 'UNREADABLE') {
    super(code);
    this.code = code;
  }
}

/** The brief belongs to ONE account: the key carries the user id, so another login on a shared browser never sees it. */
const keyFor = (userId: string) => `${KEY}.${userId}`;

export function loadStartup(userId: string): StartupContext {
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(userId)) ?? 'null') as Partial<StartupContext> | null;
    if (!raw || typeof raw !== 'object') return EMPTY_STARTUP;
    const goal = raw.goal === 'INVESTOR' || raw.goal === 'CLIENT' || raw.goal === 'PARTNER' ? raw.goal : '';
    return {
      idea: String(raw.idea ?? '').slice(0, IDEA_MAX),
      customer: String(raw.customer ?? '').slice(0, CUSTOMER_MAX),
      goal,
      fileName: String(raw.fileName ?? '').slice(0, 120),
      fileText: String(raw.fileText ?? '').slice(0, FILE_TEXT_MAX),
    };
  } catch {
    return EMPTY_STARTUP;
  }
}

export function saveStartup(userId: string, ctx: StartupContext): void {
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(ctx));
  } catch {
    /* storage blocked or full: the brief just is not remembered */
  }
}

const squash = (s: string) => s.replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').trim();

/** One short text for the server (<= SENT_MAX): the fields first, then as much of the file as still fits. Empty string = nothing to send. */
export function compactStartup(ctx: StartupContext): string {
  const goal = ctx.goal ? `Goal: talk to a ${ctx.goal.toLowerCase()}.` : '';
  const head = [ctx.idea && `Startup: ${squash(ctx.idea)}.`, ctx.customer && `Customer: ${squash(ctx.customer)}.`, goal].filter(Boolean).join(' ');
  const room = SENT_MAX - head.length - 12;
  const file = room > 60 ? squash(ctx.fileText).slice(0, room) : '';
  return [head, file && `Notes: ${file}`].filter(Boolean).join(' ').slice(0, SENT_MAX);
}

// ---- .docx: a zip; word/document.xml holds the text ----
async function inflateRaw(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > DOCX_XML_MAX) { await reader.cancel(); throw new StartupFileError('TOO_BIG'); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { all.set(c, at); at += c.length; }
  return new TextDecoder('utf-8').decode(all);
}

async function docxText(buf: ArrayBuffer): Promise<string> {
  if (typeof DecompressionStream === 'undefined') throw new StartupFileError('UNREADABLE');
  const view = new DataView(buf);
  const bytes = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new StartupFileError('UNREADABLE');
  let p = view.getUint32(eocd + 16, true);
  for (let n = view.getUint16(eocd + 10, true); n > 0 && p + 46 <= buf.byteLength; n--) {
    if (view.getUint32(p, true) !== 0x02014b50) break;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const local = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (name === 'word/document.xml') {
      if (local + 30 > buf.byteLength || view.getUint32(local, true) !== 0x04034b50) throw new StartupFileError('UNREADABLE');
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + compSize);
      const xml = method === 0 ? new TextDecoder().decode(data) : method === 8 ? await inflateRaw(data) : null;
      if (xml === null) throw new StartupFileError('UNREADABLE');
      return xml
        .replace(/<\/w:p>/g, '\n')
        .replace(/<w:tab\/>/g, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  throw new StartupFileError('UNREADABLE');
}

/** Reads a .txt / .md / .docx of at most FILE_BYTES_MAX bytes and returns its text (clipped to FILE_TEXT_MAX). Throws StartupFileError. */
export async function readStartupFile(file: File): Promise<string> {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  if (!['txt', 'md', 'docx'].includes(ext)) throw new StartupFileError('TYPE');
  if (file.size > FILE_BYTES_MAX) throw new StartupFileError('TOO_BIG');
  const text = ext === 'docx' ? await docxText(await file.arrayBuffer()) : await file.text();
  const clean = text.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, FILE_TEXT_MAX);
  if (!clean) throw new StartupFileError('EMPTY');
  return clean;
}
