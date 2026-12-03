/**
 * Creates the owner's starter NFC business card (Ia Tavdishvili) in the database this process points at.
 * Idempotent; changes NOTHING without --apply (a dry run only reports).
 *
 *   npx ts-node --transpile-only scripts/seedNfcCards.ts            # dry run
 *   npx ts-node --transpile-only scripts/seedNfcCards.ts --apply    # create the card, print its secret NFC link
 *
 * The secret link is printed ONCE here (and always visible to admins in /admin/nfc-cards); write it onto the NTAG213 chip.
 * Production: run it only with the owner's explicit go-ahead; it prints the database it is about to write to before it writes.
 */
import { prisma } from '../src/lib/prisma';
import { OWNER_CARD_SEED, ensureOwnerCard, findOwnerCardId } from '../src/services/nfcCards/seedCards';
import { NFC_URL_MAX_BYTES } from '../src/services/nfcCards/token';

function databaseLabel(): string {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '');
    return `${u.hostname}${u.port ? `:${u.port}` : ''}${u.pathname}`;
  } catch {
    return '(unknown database)';
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`Database: ${databaseLabel()}`);
  if (!apply) {
    const exists = await findOwnerCardId();
    console.log(exists ? `Dry run: the card for ${OWNER_CARD_SEED.fullName} already exists - nothing to do.` : `Dry run: would create the card for ${OWNER_CARD_SEED.fullName}. Re-run with --apply.`);
    return;
  }
  const { created, card } = await ensureOwnerCard();
  if (!created || !card) {
    console.log(`The card for ${OWNER_CARD_SEED.fullName} already exists - nothing changed.`);
    return;
  }
  const bytes = Buffer.byteLength(card.nfcUrl, 'utf8');
  console.log(`Created the card for ${card.fullName}.`);
  console.log(`NFC link: ${card.nfcUrl}  (${bytes} bytes${bytes < NFC_URL_MAX_BYTES ? ', fits the budget' : ', OVER the 45-byte budget'})`);
  console.log('Upload the portrait in /admin/nfc-cards; until then the page shows a placeholder and the saved contact has no photo.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
