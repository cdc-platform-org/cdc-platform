// Demo-mode setup a tool config can add under "demo" (only used with --auth demo, where every /api call is stubbed):
//   signedOut    : start the tour as a visitor; a "signIn" action later seeds the made-up user (auth.mjs).
//   localStorage : extra keys for the recording browser, e.g. a "tour already seen" flag that would cover the page.
//   sessionStorage: the same for per-session flags, e.g. a notice bar the visitor has already closed.
//   api          : canned API answers, inline or a file name next to the config (tools/<name>.json). Each entry:
//                  { "method": "POST", "path": "/personal-courses/lessons/x/mentor", "delayMs": 1500, "status": 200,
//                    "replies": { "ka": [body, ...], "en": [body, ...], "*": [body] } }
//                  path is what follows /api; replies are picked by the recording's UI locale ("*" = any), given out in order,
//                  and the last one repeats. Calls no entry matches keep the generic stub ({ data: [] }).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const FILE_RE = /^[a-z0-9][a-z0-9.-]*\.json$/;

function readApi(agentDir, api) {
  if (api === undefined) return [];
  if (Array.isArray(api)) return api;
  // A file name only: the fixtures live next to the configs and nothing outside tools/ can be named.
  if (typeof api !== 'string' || !FILE_RE.test(api)) throw new Error(`demo.api must be a list or a file name in tools/ (got "${api}").`);
  const file = path.join(agentDir, 'tools', api);
  if (!existsSync(file)) throw new Error(`demo.api file tools/${api} does not exist.`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function loadDemo(agentDir, demo = {}) {
  const strings = (obj) => Object.fromEntries(Object.entries(obj && typeof obj === 'object' ? obj : {}).filter(([, v]) => typeof v === 'string'));
  const api = readApi(agentDir, demo.api).map((entry, i) => {
    const method = String(entry?.method ?? 'GET').toUpperCase();
    if (!METHODS.has(method)) throw new Error(`demo.api entry ${i + 1}: unknown method "${entry?.method}".`);
    if (typeof entry.path !== 'string' || !/^\/[^\s?#]*$/.test(entry.path)) throw new Error(`demo.api entry ${i + 1}: path must start with / and have no query.`);
    const replies = entry.replies && typeof entry.replies === 'object' ? entry.replies : null;
    if (!replies || !Object.values(replies).every((list) => Array.isArray(list) && list.length)) {
      throw new Error(`demo.api entry ${i + 1}: replies must map a locale (or "*") to a non-empty list.`);
    }
    const status = Number.isInteger(entry.status) && entry.status >= 200 && entry.status <= 599 ? entry.status : 200;
    return { method, path: entry.path, status, delayMs: Math.min(Math.max(Number(entry.delayMs) || 0, 0), 5000), replies };
  });
  return { signedOut: demo.signedOut === true, localStorage: strings(demo.localStorage), sessionStorage: strings(demo.sessionStorage), api };
}

/** The path after the API prefix: "/api/personal-courses" and "/backend/api/personal-courses" both give "/personal-courses". */
export const apiPath = (pathname) => pathname.replace(/^.*?\/api(?=\/)/, '');

/** Answers for one recording: (method, pathname) -> { status, body, delayMs } or null when no entry matches. */
export function demoResponder(api, locale) {
  const served = new Map();
  return (method, pathname) => {
    const rel = apiPath(pathname);
    const entry = api.find((e) => e.method === method && e.path === rel);
    if (!entry) return null;
    const list = entry.replies[locale] ?? entry.replies['*'] ?? entry.replies.en;
    if (!list) return null;
    const n = served.get(entry) ?? 0;
    served.set(entry, n + 1);
    return { status: entry.status, body: list[Math.min(n, list.length - 1)], delayMs: entry.delayMs };
  };
}
