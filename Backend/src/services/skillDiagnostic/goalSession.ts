/**
 * Free skill diagnostic, goal flow - the anonymous test session as a SEALED token (stateless, nothing is stored for a visitor).
 * Exports: GOAL_SESSION_TTL_MS, GoalSession, PublicGoalQuestion, startGoalSession, readGoalSession.
 *
 * The questions are written per visitor, so there is no bank to look the answers up in: the token itself carries the answer key and the skill
 * areas (labels and tips for the report). It is AES-256-GCM encrypted AND authenticated (key derived from the server secret, like
 * session.ts / passportCode.ts), so the browser can neither read the key nor change anything: a flipped bit, a truncated token, a token of
 * the fixed-track flow or one sealed with another key all fail to open. The options are shuffled per visit and the token stores where the
 * correct one ended up. The question TEXT is not in the token (the page already has it); only what scoring needs is.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';
import { JWT_SECRET } from '../../utils/env';
import type { DiagnosticLang } from '../../data/skillDiagnostic';
import type { GoalDraft } from './goalQuestions';
import { shuffled } from './session';

export const GOAL_SESSION_TTL_MS = 3 * 60 * 60 * 1000;
const key = createHmac('sha256', JWT_SECRET).update('cdc-skill-diagnostic-goal-session-v1').digest();
const VERSION = 'g1'; // also the authenticated header: a token cannot be re-labelled as another version
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_TOKEN_CHARS = 12_000;

export interface GoalSession {
  /** language of the test (the report is written in it) */
  l: DiagnosticLang;
  /** expiry, ms since epoch */
  e: number;
  /** the visitor's goal (cleaned) */
  g: string;
  /** skill areas, in the order of the draft */
  s: Array<{ label: string; tip: string }>;
  /** per question: id, index into `s`, and the SHOWN index of the correct option */
  q: Array<{ id: string; s: number; c: number }>;
}

export interface PublicGoalQuestion {
  id: string;
  text: string;
  options: string[];
}

const b64 = (buf: Buffer) => buf.toString('base64url');

function seal(session: GoalSession): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(VERSION));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `${VERSION}.${b64(iv)}.${b64(encrypted)}`;
}

const isSession = (value: unknown): value is GoalSession => {
  const s = value as GoalSession | null;
  return (
    !!s && typeof s === 'object' && (s.l === 'ka' || s.l === 'en') && typeof s.e === 'number' && typeof s.g === 'string' &&
    Array.isArray(s.s) && s.s.every((skill) => typeof skill?.label === 'string' && typeof skill?.tip === 'string') &&
    Array.isArray(s.q) && s.q.every((q) => typeof q?.id === 'string' && Number.isInteger(q.s) && q.s >= 0 && q.s < s.s.length && Number.isInteger(q.c) && q.c >= 0 && q.c < 10)
  );
};

/** Opens a token; null for anything malformed, forged, re-labelled, sealed with another key, or expired. */
export function readGoalSession(token: unknown, now = Date.now()): GoalSession | null {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_CHARS) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION) return null;
  try {
    const iv = Buffer.from(parts[1], 'base64url');
    const data = Buffer.from(parts[2], 'base64url');
    if (iv.length !== IV_BYTES || data.length <= TAG_BYTES) return null;
    // Only the canonical spelling opens: Node's decoder silently ignores stray trailing characters, which would make the same token valid in many spellings.
    if (b64(iv) !== parts[1] || b64(data) !== parts[2]) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(Buffer.from(VERSION));
    decipher.setAuthTag(data.subarray(data.length - TAG_BYTES));
    const plain = Buffer.concat([decipher.update(data.subarray(0, data.length - TAG_BYTES)), decipher.final()]).toString('utf8');
    const session: unknown = JSON.parse(plain);
    return isSession(session) && session.e > now ? session : null;
  } catch {
    return null; // wrong key / flipped bit (the GCM tag does not verify) / not JSON
  }
}

/** Shuffles each question's options and seals the answer key; returns what the page may show (no key) and the token. */
export function startGoalSession(draft: GoalDraft, goal: string, lang: DiagnosticLang, now = Date.now()): { token: string; questions: PublicGoalQuestion[] } {
  const skillIndex = new Map(draft.skills.map((skill, i) => [skill.key, i]));
  const shown = draft.questions.map((question) => shuffled(question.options.length)); // shown[n][shownIndex] = originalIndex
  const session: GoalSession = {
    l: lang,
    e: now + GOAL_SESSION_TTL_MS,
    g: goal,
    s: draft.skills.map(({ label, tip }) => ({ label, tip })),
    q: draft.questions.map((question, n) => ({ id: question.id, s: skillIndex.get(question.skill) ?? 0, c: shown[n].indexOf(question.correct) })),
  };
  return {
    token: seal(session),
    questions: draft.questions.map((question, n) => ({ id: question.id, text: question.text, options: shown[n].map((original) => question.options[original]) })),
  };
}
