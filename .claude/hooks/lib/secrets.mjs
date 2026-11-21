/**
 * What counts as a secret for the CDC hooks: secret FILE names (guard S1/E1, pre-commit scan) and
 * credential PATTERNS in text (guard E2, pre-commit scan). Only high-confidence formats live here —
 * a false alarm blocks real work, so generic "password=" heuristics are left out on purpose.
 * Tests build fake keys by concatenation (tests/guard.test.mjs) so no literal key sits in the repo.
 */

const DOC_SUFFIX_RE = /\.(?:example|sample|template|dist|defaults?)$/i;
const SECRET_BASENAME_RE =
  /^(?:\.env(?:\.[\w-]+)*|id_(?:rsa|ed25519|ecdsa|dsa)|\.git-credentials|\.netrc|_netrc|\.pgpass|(?:credentials|service[-_]?account(?:[-_]?key)?)[\w.-]*\.json)$/i;
const KEY_FILE_RE = /\.(?:pem|key|p12|pfx|jks|keystore)$/i;
const SECRET_DIR_RE = /(?:^|[\\/])(?:\.ssh|\.aws|\.azure|secrets)(?:[\\/]|$)/i;

export function isSecretFile(p) {
  const s = String(p ?? '').replace(/\\/g, '/');
  const base = s.split('/').pop();
  if (!base || DOC_SUFFIX_RE.test(base)) return false;
  return SECRET_BASENAME_RE.test(base) || KEY_FILE_RE.test(base) || SECRET_DIR_RE.test(s.replace(/\/[^/]*$/, '/'));
}

/**
 * Secret paths named inside one shell word — a plain path, or code such as readFileSync('.env').
 * `.pem/.key` count only as a whole word or a path with a separator, so `obj.key` in code is not a file.
 */
export function secretPathsIn(word) {
  const w = String(word ?? '');
  const out = [];
  if (/\/proc\/[^\s'"]*environ\b/.test(w)) out.push('/proc/…/environ');
  const dir = w.match(SECRET_DIR_RE);
  if (dir) out.push(dir[0].replace(/^[\\/]/, ''));
  for (const part of w.split(/[\s'"`()[\]{},;=<>|&!?*+$%]+/)) {
    if (!part) continue;
    const base = part.split(/[\\/]/).pop();
    if (!base || DOC_SUFFIX_RE.test(base)) continue;
    if (SECRET_BASENAME_RE.test(base)) out.push(part);
    else if (KEY_FILE_RE.test(base) && (part === w || /[\\/]/.test(part))) out.push(part);
  }
  return out;
}

const LOCAL_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[?::1\]?|host\.docker\.internal|postgres|db|database|host|<[^>]*>|\$\{?\w+\}?)$/i;
const PLACEHOLDER_RE =
  /^(?:password|passwd|pass|secret|changeme|change_me|placeholder|postgres|x+|\*+|\.\.\.|<[^>]*>|\$\{?\w+\}?)$|PASSWORD|YOUR_|<|\$\{/i;

export const SECRET_PATTERNS = [
  { id: 'private-key', re: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/ },
  { id: 'stripe-live-key', re: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}/ },
  { id: 'stripe-webhook-secret', re: /\bwhsec_[0-9A-Za-z]{24,}/ },
  { id: 'anthropic-key', re: /\bsk-ant-(?:api|admin)\d{2}-[A-Za-z0-9_-]{20,}/ },
  { id: 'openai-key', re: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{16,}T3BlbkFJ[A-Za-z0-9_-]{16,}/ },
  { id: 'aws-access-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: 'github-token', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/ },
  { id: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/ },
  { id: 'google-aq-key', re: /\bAQ\.[A-Za-z0-9_-]{40,}/ },
  { id: 'slack-token', re: /\bxox[abposr]-[0-9A-Za-z-]{10,}/ },
  { id: 'sendgrid-key', re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/ },
  { id: 'npm-token', re: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { id: 'azure-storage-key', re: /\bAccountKey=[A-Za-z0-9+/]{40,}={0,2}/ },
  { id: 'azure-sas-signature', re: /[?&]sig=[A-Za-z0-9%+/]{30,}/ },
  {
    id: 'db-url-with-password',
    re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|amqps?):\/\/[^:\s/@'"]+:([^@\s'"]{6,})@([^\s/:'"?]+)/,
    keep: (m) => !LOCAL_HOST_RE.test(m[2]) && !PLACEHOLDER_RE.test(m[1]),
  },
];

/** First credential found in `text`, or null. */
export function findSecret(text) {
  const t = String(text ?? '');
  if (!t) return null;
  for (const p of SECRET_PATTERNS) {
    const re = new RegExp(p.re.source, p.re.flags.includes('g') ? p.re.flags : `${p.re.flags}g`);
    for (const m of t.matchAll(re)) {
      if (!p.keep || p.keep(m)) return { id: p.id, value: m[0], index: m.index };
    }
  }
  return null;
}

const SECRET_VAR_RE = /^(?=[A-Za-z0-9_]*[A-Za-z])[A-Za-z0-9_]*(?:SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|ACCESS_?KEY|ACCOUNT_?KEY|PRIVATE_?KEY|CONN(?:ECTION)?_?STR(?:ING)?|DATABASE_URL|DB_URL|CREDENTIALS?|_SAS|_KEY|_PAT)[A-Za-z0-9_]*$/i;

/** A variable or setting NAME that holds a secret (JWT_SECRET, GEMINI_API_KEY, …); NEXT_PUBLIC_* is public by design. */
export function isSecretVar(name) {
  return SECRET_VAR_RE.test(name) && !/^NEXT_PUBLIC_/i.test(name);
}

/** Show enough to locate a value, never enough to use it. */
export function mask(value) {
  const v = String(value ?? '');
  return `${v.slice(0, 4)}…(${v.length} chars)`;
}

/** Agent-harness files: changing them is the owner's decision (guard S10/E3). */
export function isHarnessPath(p) {
  const s = String(p ?? '').replace(/\\/g, '/');
  return (
    /(?:^|\/)\.claude\/(?:settings(?:\.local)?\.json$|(?:hooks|agents|skills|rules|commands)(?:\/|$)|THIRD_PARTY_NOTICES\.md$)/i.test(s) ||
    /(?:^|\/)\.githooks(?:\/|$)/i.test(s) ||
    /(?:^|\/)(?:CLAUDE|REVIEW)\.md$/i.test(s) ||
    /(?:^|\/)\.mcp\.json$/i.test(s)
  );
}
