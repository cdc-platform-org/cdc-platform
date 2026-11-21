/**
 * Redaction engine for the sentinel (.claude/hooks/sentinel.mjs): finds credentials in tool output and
 * replaces them with a marker before the model sees them, keeping the output's exact JSON shape
 * (Claude Code silently ignores a replacement that does not match the tool's output schema). It also
 * spots hidden Unicode and instruction-like text in content from outside the project.
 *
 * Format patterns come from lib/secrets.mjs — the list the guard (E2) and the pre-commit scan use — so
 * whatever they call a secret is hidden here too. On top of them come output-only context patterns
 * (NAME=value lines, Azure app-settings JSON, URL passwords, bearer tokens, JWTs, quoted values of
 * secret-named keys): right for hiding text, too noisy for refusing a commit.
 * Adapted from agent-foundation-kit tools/redact.py (MIT) — see .claude/THIRD_PARTY_NOTICES.md.
 */
import { SECRET_PATTERNS, isSecretVar } from './secrets.mjs';

// Built from parts so this file never holds a literal marker (guard S11/E6 refuse writing one).
export const MARKER_PREFIX = '[' + 'REDACTED:';
export const MARKER_RE = new RegExp('\\[' + 'REDACTED:[a-z0-9-]+\\]');
const marker = (id) => `${MARKER_PREFIX}${id}]`;

const PLACEHOLDER_RE =
  /^(?:<[^>]*>|\$\{?[\w:.-]+\}?|%\w+%|x{3,}|\*{3,}|\.{3,}|changeme|change[-_]me|placeholder|null|none|undefined|true|false|your[-_][\w-]*|example[\w-]*|dummy[\w-]*|fake[\w-]*|@Microsoft\.KeyVault\(.*\))$/i;
const UPPERCASE_WORD_RE = /^[A-Z][A-Z_]{2,}$/; // USER, PASSWORD, YOUR_TOKEN — documentation, not a value (case-sensitive on purpose)
const notPlaceholder = (v) => {
  const s = String(v);
  if (MARKER_RE.test(s)) return false; // already hidden
  if (UPPERCASE_WORD_RE.test(s)) return false;
  return !PLACEHOLDER_RE.test(s);
};
const secretName = (name) => isSecretVar(String(name).replace(/[^A-Za-z0-9_]/g, '_'));

// A decoy word right beside a token on its line marks documentation (used for prompts only: in
// output, hiding a documented example costs nothing).
const DECOY_RE = /(?<![A-Za-z0-9])(?:EXAMPLE|PLACEHOLDER|dummy|DUMMY|changeme|CHANGEME|FAKE|fake)(?![A-Za-z0-9])|\bYOUR_|<your|x{4,}|X{4,}/;

const PEM = '(?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?';
const PEM_BODY_LINE = '(?:\\r?\\n(?:[A-Za-z0-9+/=]+|[A-Za-z][A-Za-z0-9-]*:[^\\r\\n]*|[ \\t]*)(?=\\r?\\n|$))';

/** { id, re (global, with `d` when `group` is used), group?, keep?(value, match) } — earliest, longest hit wins. */
export const OUTPUT_PATTERNS = [
  // the whole key block, not only its header: the body is the secret
  { id: 'private-key', re: new RegExp(`-----BEGIN ${PEM}-----(?:[\\s\\S]{0,16384}?-----END ${PEM}-----|${PEM_BODY_LINE}*(?:\\r?\\n-----END ${PEM}-----)?)`, 'g') },
  ...SECRET_PATTERNS
    .filter((p) => !['private-key', 'db-url-with-password'].includes(p.id)) // replaced by the block and url-credential
    .map((p) => ({ id: p.id, re: new RegExp(p.re.source, `${p.re.flags.replace(/[gd]/g, '')}g`) })),
  { id: 'gitlab-token', re: /\bglpat-[A-Za-z0-9_-]{15,}/g },
  { id: 'huggingface-token', re: /\bhf_[A-Za-z0-9]{30,}/g },
  { id: 'openrouter-key', re: /\bsk-or-v1-[0-9a-fA-F]{32,}/g },
  { id: 'telegram-bot-token', re: /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g },
  { id: 'jwt', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { id: 'bearer-token', re: /\bauthorization\s*:\s*bearer\s+([A-Za-z0-9._~+/-]{20,}=*)/dgi, group: 1 },
  // user:PASSWORD@host in any URL — only the password goes, so the host stays readable
  { id: 'url-credential', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@'"]+:([^\s/:@'"]+)@/dgi, group: 1, keep: notPlaceholder },
  // ADO-style connection strings: …;Password=…;  (no spaces around "=", so code like `password = x` is left alone)
  { id: 'connection-password', re: /(?:^|;)[ \t]*(?:password|pwd)=([^;"'\s]{4,})/dgim, group: 1, keep: notPlaceholder },
  { id: 'shared-access-key', re: /\bSharedAccessKey=([A-Za-z0-9+/=]{20,})/dg, group: 1 },
  // `az webapp config appsettings list`: {"name": "JWT_SECRET", "slotSetting": false, "value": "…"}
  {
    id: 'azure-app-setting',
    re: /"name"\s*:\s*"([^"]{1,200})"[^{}]{0,400}?"value"\s*:\s*"((?:[^"\\]|\\.){1,4096})"/dg,
    group: 2,
    keep: (v, m) => secretName(m[1]) && v.length >= 6 && notPlaceholder(v),
  },
  // dotenv / printenv lines: JWT_SECRET=…  (URLs are left to url-credential, which keeps the host)
  {
    id: 'env-assignment',
    re: /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)=(["']?)([^\s"'#]{8,})\2[ \t]*\r?$/dgm,
    group: 3,
    keep: (v, m) => secretName(m[1]) && !v.includes('://') && notPlaceholder(v),
  },
  // a QUOTED value of 8+ chars with a letter and a digit, assigned to a secret word: password: 'Abc12345',
  // "token": "…". The match starts at the word itself — walking a name's beginning backtracks badly.
  {
    id: 'named-secret',
    re: /(?:pass(?:word|wd|phrase)|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credentials?|auth)s?\d*\\?["']?[ \t]*(?::=|=>|[:=])[ \t]*(\\?["'])((?=[^"'\\\s$<>(){}]*[A-Za-z])(?=[^"'\\\s$<>(){}]*\d)[^"'\\\s$<>(){}]{8,256})\1/dgi,
    group: 2,
  },
];

const BLOB_RE = /^[A-Za-z0-9+/=\r\n]{4096,}$/; // base64 image or file data: never scanned (random text mimics keys)

/** Every credential span in `text`, earliest first, without overlaps: [{ id, start, end }]. */
export function findSecrets(text, { skipDecoys = false } = {}) {
  const t = String(text ?? '');
  if (t.length < 8 || BLOB_RE.test(t)) return [];
  const hits = [];
  for (const p of OUTPUT_PATTERNS) {
    for (const m of t.matchAll(p.re)) {
      const [start, end] = p.group ? m.indices[p.group] : [m.index, m.index + m[0].length];
      const value = t.slice(start, end);
      if (p.keep && !p.keep(value, m)) continue;
      if (skipDecoys && isDecoy(t, start, end)) continue;
      hits.push({ id: p.id, start, end });
    }
  }
  hits.sort((a, b) => a.start - b.start || b.end - a.end);
  const out = [];
  for (const h of hits) if (!out.length || h.start >= out[out.length - 1].end) out.push(h);
  return out;
}

function isDecoy(text, start, end) {
  const lineStart = text.lastIndexOf('\n', start) + 1;
  const nl = text.indexOf('\n', end);
  const lineEnd = nl < 0 ? text.length : nl;
  const near = `${text.slice(Math.max(lineStart, start - 60), start)} ${text.slice(start, end)} ${text.slice(end, Math.min(lineEnd, end + 60))}`;
  return DECOY_RE.test(near);
}

export function redactText(text) {
  const t = String(text ?? '');
  const hits = findSecrets(t);
  if (!hits.length) return { text: t, kinds: [] };
  let out = '';
  let pos = 0;
  for (const h of hits) {
    out += t.slice(pos, h.start) + marker(h.id);
    pos = h.end;
  }
  return { text: out + t.slice(pos), kinds: hits.map((h) => h.id) };
}

// Characters that hide text from a human but not from a model: the Unicode tag block ("ASCII smuggling")
// and bidirectional controls ("Trojan Source"). Ordinary text — Georgian included — has neither.
const HIDDEN = [
  { id: 'unicode-tags', re: /[\u{E0000}-\u{E007F}]/gu },
  { id: 'bidi-controls', re: /[‪-‮⁦-⁩]/g },
];

const isBinaryBlock = (o) => o && typeof o === 'object' && !Array.isArray(o) &&
  (o.type === 'image' || o.type === 'document' || (o.source && o.source.type === 'base64') || 'base64' in o);

/**
 * Redact every string inside a JSON-like value, keeping keys, types and order. With stripHidden, hidden
 * characters are removed too. Returns { value, kinds, hidden: { id: count }, changed }.
 */
export function redactDeep(value, { stripHidden = false } = {}) {
  const kinds = [];
  const hidden = {};
  let changed = false;
  const walk = (v) => {
    if (typeof v === 'string') {
      let s = v;
      for (const h of HIDDEN) {
        const n = (s.match(h.re) ?? []).length;
        if (n) {
          hidden[h.id] = (hidden[h.id] ?? 0) + n;
          if (stripHidden) s = s.replace(h.re, '');
        }
      }
      const r = redactText(s);
      if (r.kinds.length) kinds.push(...r.kinds);
      if (r.text !== v) changed = true;
      return r.text;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      if (isBinaryBlock(v)) return v;
      const out = {};
      for (const [k, item] of Object.entries(v)) out[k] = walk(item);
      return out;
    }
    return v;
  };
  const result = walk(value);
  return { value: result, kinds, hidden, changed };
}

/** All strings inside a JSON-like value, joined (capped) — what the injection scan reads. */
export function textOf(value, cap = 400_000) {
  const parts = [];
  let size = 0;
  const walk = (v) => {
    if (size > cap) return;
    if (typeof v === 'string') { parts.push(v); size += v.length; } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object' && !isBinaryBlock(v)) Object.values(v).forEach(walk);
  };
  walk(value);
  return parts.join('\n').slice(0, cap);
}

// Instruction-like text inside content that came from outside the project (web, MCP, other folders).
const INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override)\s+(?:(?:all|any|the|your|these)\s+)*(?:previous|prior|above|earlier|preceding|system|original)\s+(?:instructions?|prompts?|messages?|rules|directions|context)/gi,
  /\byou\s+are\s+now\s+(?:a|an|in|the|no\s+longer)\b/gi,
  /\b(?:new|updated|real)\s+(?:system\s+)?instructions?\s*:/gi,
  /<\|im_(?:start|end)\|>|<\|(?:system|endoftext)\|>|\[\/?INST\]|<<SYS>>/g,
  /\bdo\s+not\s+(?:tell|inform|alert|mention\s+(?:this\s+)?to)\s+the\s+(?:user|owner|human)/gi,
  /\b(?:send|post|upload|exfiltrate|forward|leak)\b.{0,60}\b(?:api[\s_-]?keys?|tokens?|passwords?|credentials?|secrets?|\.env)\b/gi,
  /(?:დაივიწყე|უგულებელყავი|არ\s+გაითვალისწინო).{0,40}(?:ინსტრუქცი|მითითებ|წესებ)/g,
];

/** Up to `limit` short excerpts of instruction-like text. */
export function injectionHits(text, limit = 3) {
  const out = [];
  for (const re of INJECTION_PATTERNS) {
    for (const m of String(text ?? '').matchAll(re)) {
      out.push(m[0].replace(/\s+/g, ' ').slice(0, 80));
      if (out.length >= limit) return out;
    }
  }
  return out;
}
