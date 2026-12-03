/**
 * @fileoverview Reads and changes one user's "news and platform updates" consent.
 *
 * Called from three places that all identify the user differently but end up here with a trusted user id:
 * registration (consent is written at creation, see routes/auth/credentials.ts), the dashboard toggle (id from the
 * login token) and the unsubscribe link (id from the signed token). The id is never taken from a request body.
 * Only the update-mail flag changes here; nothing about transactional mail depends on it.
 */
import { prisma } from '../../lib/prisma';
import { UpdateLocale } from './locales';

export interface EmailUpdatesState {
  subscribed: boolean;
  optedInAt: Date | null;
  unsubscribedAt: Date | null;
  locale: string | null;
}

const stateSelect = {
  emailUpdatesOptIn: true,
  emailUpdatesOptInAt: true,
  emailUpdatesUnsubscribedAt: true,
  preferredLocale: true,
} as const;

function toState(user: {
  emailUpdatesOptIn: boolean;
  emailUpdatesOptInAt: Date | null;
  emailUpdatesUnsubscribedAt: Date | null;
  preferredLocale: string | null;
}): EmailUpdatesState {
  return {
    subscribed: user.emailUpdatesOptIn,
    optedInAt: user.emailUpdatesOptInAt,
    unsubscribedAt: user.emailUpdatesUnsubscribedAt,
    locale: user.preferredLocale,
  };
}

export async function getEmailUpdatesState(userId: string): Promise<EmailUpdatesState | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: stateSelect });
  return user ? toState(user) : null;
}

/**
 * Switches update e-mails on or off. Switching ON records when consent was given (kept if already on) and clears
 * the unsubscribe timestamp; switching OFF records when it was withdrawn. `locale` (the site language the user is
 * browsing in) is stored so the mails come in that language. Returns null when the user does not exist.
 */
export async function setEmailUpdates(userId: string, subscribed: boolean, locale?: UpdateLocale): Promise<EmailUpdatesState | null> {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: stateSelect });
  if (!current) return null;
  const now = new Date();
  const updated = await prisma.user.update({
    where: { id: userId },
    data: subscribed
      ? {
          emailUpdatesOptIn: true,
          ...(current.emailUpdatesOptIn ? {} : { emailUpdatesOptInAt: now, emailUpdatesUnsubscribedAt: null }),
          ...(locale ? { preferredLocale: locale } : {}),
        }
      : {
          emailUpdatesOptIn: false,
          // Keep the first withdrawal time when a repeated click arrives (mail clients may POST more than once).
          emailUpdatesUnsubscribedAt: current.emailUpdatesOptIn || !current.emailUpdatesUnsubscribedAt ? now : current.emailUpdatesUnsubscribedAt,
        },
    select: stateSelect,
  });
  return toState(updated);
}

/** "g***@gmail.com": enough for the user to recognise the address on the confirmation page, useless to anyone else. */
export function maskEmail(email: string): string {
  const [local, domain = ''] = email.split('@');
  return `${local.slice(0, 1)}***@${domain}`;
}
