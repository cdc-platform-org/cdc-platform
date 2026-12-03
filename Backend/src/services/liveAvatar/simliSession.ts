// ============================================================
// Simli live video avatar — server side. Mints a short-lived session token
// so the browser can open a real-time avatar stream WITHOUT ever seeing
// SIMLI_API_KEY (the key only lives in this process' environment).
//
// We call Simli's REST endpoint directly (the same one the `simli-client`
// SDK's generateSimliSessionToken wraps) so the Backend needs no extra
// dependency. The browser side (Frontend/src/components/liveAvatar) uses
// `simli-client` to consume the token. Speech audio comes from
// services/ai/azureSpeechService.ts (see routes/liveAvatar.ts).
// ============================================================
import { SIMLI_API_KEY, SIMLI_FACE_ID } from '../../utils/env';
import { LANGUAGE_TEACHER_LIMITS } from '../../config/languageTeacher/limits';

const SIMLI_TOKEN_URL = 'https://api.simli.ai/compose/token';
const TOKEN_REQUEST_TIMEOUT_MS = 15_000;

// A session hangs up on its own after this much silence, so an open tab
// that nobody talks to stops burning paid minutes. The client reconnects
// transparently on the next message. Both numbers live in
// config/languageTeacher/limits.ts (one place for every Aia limit).
export const AVATAR_MAX_IDLE_SECONDS = LANGUAGE_TEACHER_LIMITS.videoIdleSeconds;
// Hard ceiling for one session, regardless of activity.
export const AVATAR_MAX_SESSION_SECONDS = LANGUAGE_TEACHER_LIMITS.videoMaxSessionSeconds;

export class SimliError extends Error {
  status: number;
  constructor(message: string, status: number = 502) {
    super(message);
    this.name = 'SimliError';
    this.status = status;
  }
}

export function isSimliConfigured(): boolean {
  return Boolean(SIMLI_API_KEY && SIMLI_FACE_ID);
}

export interface AvatarSession {
  sessionToken: string;
  maxIdleSeconds: number;
  maxSessionSeconds: number;
}

/**
 * `maxSessionSeconds` is what the user's remaining daily video budget allows
 * (see videoSessions.startVideoSession): Simli itself ends the stream at that
 * length, so the daily limit holds even if the browser never hangs up.
 */
export async function createAvatarSession(maxSessionSeconds: number = AVATAR_MAX_SESSION_SECONDS): Promise<AvatarSession> {
  if (!isSimliConfigured()) {
    throw new SimliError('Live avatar is not configured (SIMLI_API_KEY/SIMLI_FACE_ID missing).', 501);
  }

  let response: Response;
  try {
    response = await fetch(SIMLI_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-simli-api-key': SIMLI_API_KEY },
      body: JSON.stringify({
        faceId: SIMLI_FACE_ID,
        maxSessionLength: maxSessionSeconds,
        maxIdleTime: AVATAR_MAX_IDLE_SECONDS,
        audioInputFormat: 'pcm16',
      }),
      signal: AbortSignal.timeout(TOKEN_REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
      throw new SimliError('Simli session request timed out.', 503);
    }
    throw err;
  }

  if (!response.ok) {
    // Never echo the upstream body to the client verbatim — it can name the
    // account / plan. Log-worthy detail stays in the message for server logs
    // only via the status code.
    throw new SimliError(`Simli session request failed (HTTP ${response.status}).`, response.status === 429 ? 429 : 502);
  }

  const data = (await response.json().catch(() => null)) as { session_token?: unknown } | null;
  if (!data || typeof data.session_token !== 'string' || !data.session_token) {
    throw new SimliError('Simli returned no session token.', 502);
  }
  return { sessionToken: data.session_token, maxIdleSeconds: AVATAR_MAX_IDLE_SECONDS, maxSessionSeconds };
}
