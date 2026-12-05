/**
 * Help-chat transport, runs in the BACKGROUND worker only (it holds the token, and extension
 * pages with host permission are not subject to page CORS). Content scripts and the side panel
 * send {type:'chat'} messages (shared/messages.ts) and get a ChatResult back.
 * No backend configured -> mockResponder (no network, no cost).
 */
import type { ChatResult } from '../shared/messages';
import type { Settings } from '../shared/storage';
import { mockRespond } from './mockResponder';
import type { ChatRequest, ChatResponse } from './types';
import { getLesson } from '../lessons';
import { isSafeSourceUrl } from '../shared/cdc';

export function chatEndpoint(apiBaseUrl: string, path = 'chat'): string | null {
  const base = apiBaseUrl.trim().replace(/\/+$/, '');
  if (!base) return null;
  try {
    const u = new URL(base);
    // https only, except a local dev API.
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))) return null;
  } catch {
    return null;
  }
  return `${base}/api/office-tutor/${path}`;
}

export async function askTutor(req: ChatRequest, settings: Settings, fetchImpl: typeof fetch = fetch): Promise<ChatResult> {
  const url = chatEndpoint(settings.apiBaseUrl);
  if (!url || !settings.apiToken) return { ok: true, response: mockRespond(req) };
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiToken}` },
      body: JSON.stringify(req),
    });
  } catch {
    return { ok: false, error: 'network' };
  }
  // The server feature flag is off (OFFICE_TUTOR_CHAT_ENABLED unset): keep helping offline.
  if (res.status === 503) return { ok: true, response: mockRespond(req) };
  if (res.status === 429) return { ok: false, error: 'limit' };
  // Token revoked or expired: say so (the side panel offers "Sign in with CDC" again).
  if (res.status === 401 || res.status === 403) return { ok: false, error: 'auth' };
  if (!res.ok) return { ok: false, error: 'network' };
  const body = (await res.json().catch(() => null)) as { data?: ChatResponse } | null;
  if (!body?.data || typeof body.data.answer !== 'string') return { ok: false, error: 'network' };
  return { ok: true, response: toResponse(body.data) };
}

/** Keeps only well-formed fields; source links only to Microsoft Learn (shared/cdc.ts). */
export function toResponse(d: ChatResponse): ChatResponse {
  const out: ChatResponse = { answer: d.answer };
  if (Array.isArray(d.showMe) && d.showMe.length) out.showMe = d.showMe;
  const sources = Array.isArray(d.sources) ? d.sources.filter((x) => x && typeof x.title === 'string' && isSafeSourceUrl(x.url)).slice(0, 6) : [];
  if (sources.length) out.sources = sources.map((x) => ({ title: x.title.slice(0, 120), url: x.url }));
  if (typeof d.lessonId === 'string' && getLesson(d.lessonId)) out.lessonId = d.lessonId;
  if (typeof d.logId === 'string' && /^[0-9a-f-]{36}$/i.test(d.logId)) out.logId = d.logId;
  return out;
}

/** Thumbs up/down on a server answer. Mock answers have no logId and are never sent. */
export async function rateAnswer(logId: string, rating: 1 | -1, settings: Settings, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const url = chatEndpoint(settings.apiBaseUrl, 'rate');
  if (!url || !settings.apiToken) return false;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiToken}` },
      body: JSON.stringify({ logId, rating }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
