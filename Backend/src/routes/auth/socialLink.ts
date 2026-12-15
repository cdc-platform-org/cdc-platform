/**
 * Linking a Google / GitHub / Facebook identity to an EXISTING e-mail account (routes/auth/oauth.ts) — security
 * audit F3 (2026-12-05).
 *
 * Password registration accepts any address without proving ownership, so a stranger can register someone else's
 * e-mail first (with a password they chose, and a session they hold). When the real owner later signs in with a
 * provider that has verified that address, the account used to be merged as-is: the stranger's password and session
 * kept working on the owner's account. If the account's e-mail was never verified, linking therefore also ends
 * whatever the earlier, unproven registration left behind: the password becomes an unusable random one, outstanding
 * reset/verification links are dropped, a payout IBAN typed in meanwhile is cleared, and every earlier session
 * (login tokens and Office Tutor device tokens) is revoked. A verified account links untouched.
 */
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { Prisma, User } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { forgetCachedRevocation, revocationUpdate } from '../../services/account/sessionRevocation';
import { revokeAllDeviceTokens } from '../../services/officeTutor/deviceTokens';

export type SocialProvider = 'google' | 'github' | 'facebook';

function providerColumn(provider: SocialProvider, providerUserId: string): Prisma.UserUpdateInput {
  if (provider === 'google') return { googleId: providerUserId };
  if (provider === 'github') return { githubId: providerUserId };
  return { facebookId: providerUserId };
}

/** Attaches the provider identity to `user` (the provider vouches for the e-mail) and returns the updated user. */
export async function linkSocialIdentity(user: User, provider: SocialProvider, providerUserId: string): Promise<User> {
  const link = providerColumn(provider, providerUserId);
  if (user.emailVerifiedAt) {
    return prisma.user.update({ where: { id: user.id }, data: link });
  }

  const wipe: Prisma.UserUpdateManyMutationInput = {
    ...link,
    emailVerifiedAt: new Date(),
    // Same "unusable password" as a social-only sign-up.
    password: await bcrypt.hash(crypto.randomUUID(), 12),
    passwordResetToken: null,
    passwordResetTokenExpires: null,
    emailVerificationToken: null,
    emailVerificationTokenExpires: null,
    // Money must never go to a payout account the stranger typed in before the owner arrived.
    payoutIban: null,
    payoutIbanUpdatedAt: null,
    ...revocationUpdate(),
  };
  // Only the request that really flips unverified -> verified wipes. Google One Tap can fire twice (oauth.ts), and a
  // second wipe would move the session version again and revoke the token the first request just handed out.
  const { count } = await prisma.user.updateMany({ where: { id: user.id, emailVerifiedAt: null }, data: wipe });
  if (count === 0) {
    // Someone verified the account between our read and this write: nothing left to wipe, just attach the identity.
    return prisma.user.update({ where: { id: user.id }, data: link });
  }
  forgetCachedRevocation(user.id);
  // Office Tutor extension tokens live 180 days and do not look at sessionsRevokedAt, so they end here too.
  await revokeAllDeviceTokens(user.id);
  return prisma.user.findUniqueOrThrow({ where: { id: user.id } });
}
