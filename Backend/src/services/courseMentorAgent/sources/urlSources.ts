/**
 * Course Mentor sources — learning material from a link.
 * Exports: MAX_URL_BYTES, extractTextFromUrl, rewriteShareLink, youtubeVideoId, assertPublicHost,
 *   isPrivateAddress, ipv6ToBytes, guardedLookup.
 *
 * Supports: any public web page (readable text), direct file links (routed to
 * fileExtractors.ts by type), Google Docs / Slides / Sheets / Drive links that
 * are shared "anyone with the link" (rewritten to their export URLs), and
 * YouTube captions when YouTube serves them. Since 2025 YouTube often blocks
 * caption downloads without a browser token; then the teacher gets a clear
 * message to paste the transcript instead (documentIngestion.ingestText).
 * Security: the URL comes from a user, so every hop (incl. redirects) must
 * resolve to a public IP — no localhost, private ranges or cloud metadata
 * endpoints (SSRF), in any IPv4/IPv6 spelling (incl. IPv4-mapped, NAT64,
 * 6to4) — and the checked IP is the one the socket connects to (the check
 * runs inside the connection's DNS lookup). Size/time are capped.
 */
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import zlib from 'zlib';
import { Readable } from 'stream';
import { extractTextFromFile, htmlToText, extensionOf, ExtractedText, SUPPORTED_FILE_EXTENSIONS } from './fileExtractors';

export const MAX_URL_BYTES = 40 * 1024 * 1024;
const TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 4;
const UA = 'Mozilla/5.0 (compatible; CDC-Mentor/1.0)';
const PRIVATE_MESSAGE = 'This link points to a private address.';

// ---- address classification ------------------------------------------------

function ipv4ToBytes(ip: string): number[] | null {
  if (!net.isIPv4(ip)) return null;
  return ip.split('.').map(Number);
}

// Full IPv6 parser -> 16 bytes. Handles "::" compression, a trailing dotted
// IPv4 part (::ffff:127.0.0.1) and zone ids (fe80::1%eth0). Node's URL parser
// rewrites [::ffff:127.0.0.1] to [::ffff:7f00:1], so string prefix checks are
// not enough; we always compare bytes.
export function ipv6ToBytes(input: string): number[] | null {
  const ip = input.split('%')[0].toLowerCase();
  if (!net.isIPv6(ip)) return null;
  let head = ip;
  let tail4: number[] = [];
  const lastColon = ip.lastIndexOf(':');
  const maybe4 = ip.slice(lastColon + 1);
  if (maybe4.includes('.')) {
    const b = ipv4ToBytes(maybe4);
    if (!b) return null;
    tail4 = b;
    head = ip.slice(0, lastColon + 1) + '0:0';
  }
  const [left, right] = head.includes('::') ? head.split('::') : [head, undefined];
  const l = left ? left.split(':').filter((x) => x !== '') : [];
  const r = right !== undefined ? right.split(':').filter((x) => x !== '') : [];
  const groups = right !== undefined ? [...l, ...Array(8 - l.length - r.length).fill('0'), ...r] : l;
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) {
    const n = parseInt(g, 16);
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  if (tail4.length) bytes.splice(12, 4, ...tail4);
  return bytes;
}

function inV4(b: number[], net4: [number, number, number, number], bits: number): boolean {
  for (let i = 0; i < 4; i++) {
    const take = Math.max(0, Math.min(8, bits - i * 8));
    if (take === 0) return true;
    const mask = (0xff << (8 - take)) & 0xff;
    if ((b[i] & mask) !== (net4[i] & mask)) return false;
  }
  return true;
}

// IPv4 ranges that are not globally reachable (RFC 6890 / IANA special-purpose).
const BLOCKED_V4: [[number, number, number, number], number][] = [
  [[0, 0, 0, 0], 8], [[10, 0, 0, 0], 8], [[100, 64, 0, 0], 10], [[127, 0, 0, 0], 8],
  [[168, 63, 129, 16], 32], // Azure's virtual public IP (platform DNS / health probes / wire server): public-looking, but never a web page
  [[169, 254, 0, 0], 16], [[172, 16, 0, 0], 12], [[192, 0, 0, 0], 24], [[192, 0, 2, 0], 24],
  [[192, 88, 99, 0], 24], [[192, 168, 0, 0], 16], [[198, 18, 0, 0], 15], [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24], [[224, 0, 0, 0], 4], [[240, 0, 0, 0], 4],
];

function isBlockedV4(b: number[]): boolean {
  return BLOCKED_V4.some(([n, bits]) => inV4(b, n, bits));
}

function startsWith(b: number[], prefix: number[], bits: number): boolean {
  for (let i = 0; i * 8 < bits; i++) {
    const take = Math.min(8, bits - i * 8);
    const mask = (0xff << (8 - take)) & 0xff;
    if ((b[i] & mask) !== ((prefix[i] ?? 0) & mask)) return false;
  }
  return true;
}

function isBlockedV6(b: number[]): boolean {
  const zero10 = b.slice(0, 10).every((x) => x === 0);
  // ::/96 (unspecified, loopback, deprecated IPv4-compatible) and
  // ::ffff:0:0/96 (IPv4-mapped): judge by the embedded IPv4 address.
  if (zero10 && ((b[10] === 0 && b[11] === 0) || (b[10] === 0xff && b[11] === 0xff))) {
    const v4 = b.slice(12);
    if (b[10] === 0 && v4.every((x) => x === 0)) return true; // ::
    if (b[10] === 0 && v4[0] === 0 && v4[1] === 0 && v4[2] === 0 && v4[3] === 1) return true; // ::1
    return b[10] === 0xff ? isBlockedV4(v4) : true; // IPv4-compatible is never legitimate
  }
  // NAT64 (64:ff9b::/96) carries an IPv4 address in the last 4 bytes.
  if (startsWith(b, [0x00, 0x64, 0xff, 0x9b], 32) && b.slice(4, 12).every((x) => x === 0)) return isBlockedV4(b.slice(12));
  // 6to4 (2002::/16) carries an IPv4 address in bytes 2-5.
  if (startsWith(b, [0x20, 0x02], 16)) return isBlockedV4(b.slice(2, 6));
  const blocked: [number[], number][] = [
    [[0x00, 0x64, 0xff, 0x9b, 0x00, 0x01], 48], // local-use NAT64
    [[0x01, 0x00], 64],                           // discard-only
    [[0x20, 0x01, 0x00, 0x00], 23],               // IETF protocol assignments incl. Teredo
    [[0x20, 0x01, 0x0d, 0xb8], 32],               // documentation
    [[0xfc], 7],                                  // unique local
    [[0xfe, 0x80], 10],                           // link local
    [[0xfe, 0xc0], 10],                           // site local (deprecated)
    [[0xff], 8],                                  // multicast
  ];
  return blocked.some(([p, bits]) => startsWith(b, p, bits));
}

// True for anything that is not a normal public unicast address (and for
// anything that does not parse, to fail closed).
export function isPrivateAddress(ip: string): boolean {
  const v4 = ipv4ToBytes(ip);
  if (v4) return isBlockedV4(v4);
  const v6 = ipv6ToBytes(ip);
  if (v6) return isBlockedV6(v6);
  return true;
}

function checkUrlShape(url: URL): void {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Only http(s) links are supported.');
  if (url.username || url.password) throw new Error('Links with credentials are not allowed.');
}

export async function assertPublicHost(url: URL): Promise<void> {
  checkUrlShape(url);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(host) ? [host] : (await dns.promises.lookup(host, { all: true })).map((a) => a.address);
  if (addrs.length === 0 || addrs.some(isPrivateAddress)) throw new Error(PRIVATE_MESSAGE);
}

// The address check is done inside the socket's own DNS lookup, so the IP
// that was checked is the IP that is connected to (no DNS-rebinding gap
// between "check" and "connect").
type LookupCb = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;
export function guardedLookup(hostname: string, options: dns.LookupOptions, callback: LookupCb): void {
  dns.lookup(hostname, { all: true, family: options.family ?? 0, hints: options.hints }, (err, addrs) => {
    if (err) return callback(err, '');
    const list = addrs as dns.LookupAddress[];
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error(PRIVATE_MESSAGE), { code: 'EPRIVATEADDR' }), '');
    }
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

interface RawResponse { status: number; headers: http.IncomingHttpHeaders; body: Readable }

function requestOnce(url: URL): Promise<RawResponse> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && isPrivateAddress(host)) return Promise.reject(new Error(PRIVATE_MESSAGE));
  const mod = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      url,
      {
        method: 'GET',
        lookup: guardedLookup as unknown as typeof dns.lookup,
        headers: { 'user-agent': UA, accept: '*/*', 'accept-encoding': 'gzip, deflate, br' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
      (res) => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: res })
    );
    req.on('error', reject);
    req.end();
  });
}

function decoded(res: RawResponse): Readable {
  const enc = String(res.headers['content-encoding'] ?? '').toLowerCase();
  if (enc === 'gzip' || enc === 'x-gzip') return res.body.pipe(zlib.createGunzip());
  if (enc === 'deflate') return res.body.pipe(zlib.createInflate());
  if (enc === 'br') return res.body.pipe(zlib.createBrotliDecompress());
  return res.body;
}

export async function safeFetch(rawUrl: string, maxBytes: number = MAX_URL_BYTES): Promise<{ buffer: Buffer; contentType: string; finalUrl: URL; filename: string }> {
  let url = new URL(rawUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    checkUrlShape(url);
    const res = await requestOnce(url);
    const location = res.headers.location;
    if (res.status >= 300 && res.status < 400 && location) {
      res.body.resume();
      url = new URL(location, url);
      continue;
    }
    if (res.status < 200 || res.status >= 300) {
      res.body.resume();
      throw new Error(`The link returned HTTP ${res.status}. Is it public?`);
    }
    const declared = Number(res.headers['content-length'] ?? 0);
    if (declared > maxBytes) {
      res.body.destroy();
      throw new Error(`The linked file is too large (max ${Math.round(maxBytes / (1024 * 1024))} MB).`);
    }
    const stream = decoded(res);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
      size += buf.length;
      if (size > maxBytes) {
        res.body.destroy();
        stream.destroy();
        throw new Error(`The linked file is too large (max ${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      parts.push(buf);
    }
    const disposition = String(res.headers['content-disposition'] ?? '');
    const named = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(disposition)?.[1];
    let filename = named ?? url.pathname.split('/').pop() ?? 'download';
    try { filename = decodeURIComponent(filename); } catch { /* keep raw */ }
    return { buffer: Buffer.concat(parts), contentType: String(res.headers['content-type'] ?? '').toLowerCase(), finalUrl: url, filename: filename || 'download' };
  }
  throw new Error('Too many redirects.');
}

// Google "share" links -> direct export of a readable format.
export function rewriteShareLink(raw: string): string {
  const u = new URL(raw);
  if (u.hostname === 'docs.google.com') {
    const m = /^\/(document|presentation|spreadsheets)\/d\/([\w-]+)/.exec(u.pathname);
    if (m) {
      const fmt = m[1] === 'document' ? 'docx' : m[1] === 'presentation' ? 'pptx' : 'xlsx';
      return `https://docs.google.com/${m[1]}/d/${m[2]}/export?format=${fmt}`;
    }
  }
  if (u.hostname === 'drive.google.com') {
    const id = /\/file\/d\/([\w-]+)/.exec(u.pathname)?.[1] ?? u.searchParams.get('id');
    if (id) return `https://drive.google.com/uc?export=download&id=${id}`;
  }
  return raw;
}

export function youtubeVideoId(raw: string): string | null {
  const u = new URL(raw);
  if (u.hostname === 'youtu.be') return u.pathname.slice(1) || null;
  if (/(^|\.)youtube\.com$/.test(u.hostname)) {
    return u.searchParams.get('v') ?? /^\/(shorts|embed|live)\/([\w-]{6,})/.exec(u.pathname)?.[2] ?? null;
  }
  return null;
}

// Captions via the public watch page's caption tracks. Prefers the
// teacher's language, then any manual track, then auto-generated.
async function youtubeTranscript(videoId: string, preferLang: string): Promise<ExtractedText> {
  const page = await safeFetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=${preferLang}`);
  const html = page.buffer.toString('utf8');
  const title = /<title>([^<]*)<\/title>/.exec(html)?.[1]?.replace(/ - YouTube$/, '') ?? 'YouTube';
  const tracksJson = /"captionTracks":(\[.*?\])/.exec(html)?.[1];
  if (!tracksJson) throw new Error('YouTube does not allow automatic transcript download for this video. Open the video, click "...more" -> "Show transcript", copy the text and add it with "Paste text".');
  const tracks = JSON.parse(tracksJson) as { baseUrl: string; languageCode: string; kind?: string }[];
  const pick =
    tracks.find((t) => t.languageCode === preferLang && t.kind !== 'asr') ??
    tracks.find((t) => t.kind !== 'asr') ??
    tracks.find((t) => t.languageCode === preferLang) ??
    tracks[0];
  const xml = (await safeFetch(pick.baseUrl.replace(/\\u0026/g, '&'))).buffer.toString('utf8');
  const lines = [...xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map((m) =>
    m[1].replace(/&amp;#39;|&#39;/g, "'").replace(/&amp;quot;|&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  );
  if (lines.length === 0) throw new Error('YouTube does not allow automatic transcript download for this video. Open the video, click "...more" -> "Show transcript", copy the text and add it with "Paste text".');
  return { text: `# ${title}\n\n${lines.join(' ').replace(/\s+/g, ' ')}`, note: `YouTube captions (${pick.languageCode})` };
}

export async function extractTextFromUrl(raw: string, preferLang: string, opts: { ocrPageLimit?: number; azureOnly: boolean }): Promise<ExtractedText & { title: string }> {
  const ytId = youtubeVideoId(raw);
  if (ytId) {
    const t = await youtubeTranscript(ytId, preferLang);
    return { ...t, title: t.text.split('\n')[0].replace(/^# /, '') };
  }
  const fetched = await safeFetch(rewriteShareLink(raw));
  const ext = extensionOf(fetched.filename);
  if (fetched.contentType.includes('text/html') && !SUPPORTED_FILE_EXTENSIONS.includes(ext)) {
    const html = fetched.buffer.toString('utf8');
    if (/accounts\.google\.com|ServiceLogin/.test(fetched.finalUrl.href)) throw new Error('This Google link is not shared publicly ("Anyone with the link").');
    const title = /<title>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() || fetched.finalUrl.hostname;
    return { text: htmlToText(html), title };
  }
  // A file behind the link: pick the parser from the extension, falling back to the content type.
  const byType: Record<string, string> = {
    'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv', 'text/markdown': 'md',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/epub+zip': 'epub', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
  };
  const type = SUPPORTED_FILE_EXTENSIONS.includes(ext) ? ext : byType[fetched.contentType.split(';')[0].trim()];
  if (!type) throw new Error('This link does not point to a supported page or file.');
  const name = SUPPORTED_FILE_EXTENSIONS.includes(ext) ? fetched.filename : `${fetched.filename}.${type}`;
  const extracted = await extractTextFromFile(fetched.buffer, name, fetched.contentType, { ocrPageLimit: opts.ocrPageLimit, azureOnly: opts.azureOnly });
  return { ...extracted, title: fetched.filename };
}
