/**
 * Starter NFC card for the owner (Ia Tavdishvili), so the admin list is never empty and the first chip can be
 * written right away. Idempotent: running it again finds the card by name + e-mail and changes nothing.
 * The photo is NOT seeded: upload it in /admin/nfc-cards (until then the page shows a neon initials placeholder).
 * CLI wrapper: scripts/seedNfcCards.ts (dry run unless --apply).
 */
import { prisma } from '../../lib/prisma';
import { AdminCard, DEFAULT_ORGANIZATION, createCard } from './cardService';
import type { NfcCardCreateInput } from '../../schemas/nfcCardSchemas';

export const OWNER_CARD_SEED: NfcCardCreateInput = {
  fullName: 'Ia Tavdishvili',
  jobTitle: 'Co-founder and CEO of CDC',
  organization: DEFAULT_ORGANIZATION,
  theme: 'cdc-neon',
  phone: '+995 551 14 14 11',
  email: 'contact@cdc.org.ge',
  websiteUrl: 'https://www.cdc.org.ge/en',
  isActive: true,
  socialLinks: [
    { kind: 'facebook', url: 'https://www.facebook.com/cdc.iakodigital' },
    {
      kind: 'linkedin',
      url: 'https://www.linkedin.com/in/cdc-%E1%83%AA%E1%83%98%E1%83%A4%E1%83%A0%E1%83%A3%E1%83%9A%E1%83%98-%E1%83%9E%E1%83%A0%E1%83%9D%E1%83%A4%E1%83%94%E1%83%A1%E1%83%98%E1%83%94%E1%83%91%E1%83%98%E1%83%A1-%E1%83%AA%E1%83%94%E1%83%9C%E1%83%A2%E1%83%A0%E1%83%98-473404428/',
    },
  ],
};

export async function findOwnerCardId(): Promise<string | null> {
  const existing = await prisma.nfcBusinessCard.findFirst({
    where: { fullName: OWNER_CARD_SEED.fullName, email: OWNER_CARD_SEED.email },
    select: { id: true },
  });
  return existing?.id ?? null;
}

/** Creates the owner's card unless it already exists. `card` is only returned when it was just created. */
export async function ensureOwnerCard(createdById: string | null = null): Promise<{ created: boolean; card: AdminCard | null }> {
  if (await findOwnerCardId()) return { created: false, card: null };
  return { created: true, card: await createCard(OWNER_CARD_SEED, createdById) };
}
