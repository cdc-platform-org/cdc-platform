/**
 * Strict shape of a login (session) JWT — security audit F1 (2026-12-05).
 *
 * jwt.verify() only proves that WE signed a token, not WHAT kind of token it is: OAuth `state` tokens (anyone can
 * get one from GET /auth/github) and exam-session tokens are signed with the same secret. Casting the payload to
 * "a session" let a state token through with `userId` undefined, which later dropped Prisma ownership filters
 * (`where: { userId: undefined }` matches every row). So the payload is parsed here, and anything that is not
 * exactly a session — wrong or missing claims, or another `purpose` — is refused.
 *
 * Tokens signed before the `purpose` claim existed carry none and are still accepted until they expire (login
 * tokens live 7 days, routes/auth/shared.ts signToken); every token signed from now on has purpose "session".
 * The check below stays strict about every other claim for both kinds, which is what keeps state tokens out.
 */
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { JWT_SECRET } from '../../utils/env';

export const SESSION_TOKEN_PURPOSE = 'session';

const sessionClaimsSchema = z.object({
  userId: z.string().min(1).max(128),
  role: z.enum(['Student', 'Mentor', 'SuperAdmin', 'Client']),
  email: z.string().min(3).max(320),
  // Absent on tokens signed before this claim existed; any OTHER value (e.g. "oauth-state") is refused.
  purpose: z.literal(SESSION_TOKEN_PURPOSE).optional(),
  sid: z.string().max(256).nullish(),
  sv: z.number().int().nonnegative().optional(),
  iat: z.number().optional(),
});

export type SessionClaims = Omit<z.infer<typeof sessionClaimsSchema>, 'sid'> & { sid?: string };

/** The claims of a validly signed, unexpired session token — or null for anything else (never throws). */
export function verifySessionToken(token: string): SessionClaims | null {
  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
  if (typeof payload === 'string') return null;
  const parsed = sessionClaimsSchema.safeParse(payload);
  if (!parsed.success) return null;
  const { sid, ...rest } = parsed.data;
  return { ...rest, ...(sid ? { sid } : {}) };
}
