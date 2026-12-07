/**
 * Free skill diagnostic - the anonymous test session (stateless, nothing is stored for a visitor).
 * Exports: SESSION_TTL_MS, DiagnosticSession, PublicQuestion, shuffled, startSession, readSession, toAnswerIndexes.
 *
 * Starting a test hands out the questions with the options in a random order per visit, plus a signed token that remembers the track,
 * the question ids and the option permutations (HMAC-SHA256 over the payload, key derived from the server secret, like services/passportCode.ts).
 * The correct answers never leave the server: on submit the token is verified, the learner's picks are mapped back through the permutation and
 * compared with the bank. A forged or changed token fails the signature check; an old one fails the expiry.
 */
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { JWT_SECRET } from '../../utils/env';
import { BankQuestion, DiagnosticLang, TrackDef } from '../../data/skillDiagnostic';

export const SESSION_TTL_MS = 3 * 60 * 60 * 1000;
const key = createHmac('sha256', JWT_SECRET).update('cdc-skill-diagnostic-session-v1').digest();

export interface DiagnosticSession {
  /** track id */
  t: string;
  /** question ids, in the order shown */
  q: string[];
  /** per question: perm[shownIndex] = originalIndex */
  p: number[][];
  /** expiry, ms since epoch */
  e: number;
}

export interface PublicQuestion {
  id: string;
  text: string;
  options: string[];
}

const b64 = (buf: Buffer) => buf.toString('base64url');
const sign = (body: string) => b64(createHmac('sha256', key).update(body).digest());

/** A random permutation of 0..length-1 (also used by the goal flow's sealed session). */
export function shuffled(length: number): number[] {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export function startSession(track: TrackDef, lang: DiagnosticLang, now = Date.now()): { token: string; questions: PublicQuestion[] } {
  const order = shuffled(track.questions.length);
  const questions = order.map((i) => track.questions[i]);
  const perms = questions.map((question) => shuffled(question.options[lang].length));
  const session: DiagnosticSession = { t: track.id, q: questions.map((question) => question.id), p: perms, e: now + SESSION_TTL_MS };
  const body = b64(Buffer.from(JSON.stringify(session)));
  return {
    token: `${body}.${sign(body)}`,
    questions: questions.map((question, n) => ({ id: question.id, text: question.text[lang], options: perms[n].map((original) => question.options[lang][original]) })),
  };
}

/** Returns the session, or null for a malformed, forged or expired token. */
export function readSession(token: unknown, now = Date.now()): DiagnosticSession | null {
  if (typeof token !== 'string' || token.length > 4000) return null;
  const [body, signature, extra] = token.split('.');
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const session = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as DiagnosticSession;
    if (typeof session.t !== 'string' || !Array.isArray(session.q) || !Array.isArray(session.p) || session.q.length !== session.p.length || typeof session.e !== 'number') return null;
    return session.e > now ? session : null;
  } catch {
    return null;
  }
}

/** Maps the shown option indexes the learner picked back to the bank's original indexes (null = unanswered or out of range). */
export function toAnswerIndexes(session: DiagnosticSession, answers: Record<string, unknown>, questions: BankQuestion[]): Map<string, number | null> {
  const result = new Map<string, number | null>();
  session.q.forEach((id, n) => {
    const picked = answers[id];
    const perm = session.p[n];
    const valid = typeof picked === 'number' && Number.isInteger(picked) && picked >= 0 && picked < perm.length;
    result.set(id, valid && questions.some((question) => question.id === id) ? perm[picked as number] : null);
  });
  return result;
}
