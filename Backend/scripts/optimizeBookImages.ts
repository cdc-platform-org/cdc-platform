/**
 * Script: compress existing children's-book page illustrations to WebP.
 * Usage (DATABASE_URL + storage env of the target environment):
 *   npx ts-node scripts/optimizeBookImages.ts            # dry run, prints savings
 *   npx ts-node scripts/optimizeBookImages.ts --apply    # writes
 *   ... --book <id>   limit to one book
 *
 * Idempotent and non-destructive: for each page image that is still a PNG/JPEG
 * it writes a NEW key (<old>.webp), points sceneSpec.imageKey at it, and
 * leaves the original blob in place (delete later once verified). Pages
 * already WebP are skipped, so re-running does nothing.
 */
import { prisma } from '../src/lib/prisma';
import { readBookAsset, storeBookAsset } from '../src/services/childrensBook/bookStorageService';
import { optimizeBookIllustration } from '../src/services/childrensBook/bookImageOptimizer';

async function main() {
  const apply = process.argv.includes('--apply');
  const bookArg = process.argv.indexOf('--book');
  const onlyBook = bookArg > -1 ? process.argv[bookArg + 1] : undefined;

  const pages = await prisma.bookPage.findMany({
    where: { ...(onlyBook ? { bookProjectId: onlyBook } : {}), acceptedEventId: { not: null } },
    select: { id: true, bookProjectId: true, pageNumber: true, sceneSpec: true },
  });
  let before = 0, after = 0, converted = 0, skipped = 0, failed = 0;
  for (const page of pages) {
    const scene = (page.sceneSpec ?? {}) as { imageKey?: string; imageMimeType?: string };
    if (!scene.imageKey || scene.imageMimeType === 'image/webp' || scene.imageKey.endsWith('.webp')) { skipped += 1; continue; }
    try {
      const original = await readBookAsset(scene.imageKey);
      const out = await optimizeBookIllustration(original, scene.imageMimeType ?? 'image/png');
      if (!out.optimized) { skipped += 1; continue; }
      before += original.length;
      after += out.buffer.length;
      converted += 1;
      const key = scene.imageKey.replace(/\.[a-z0-9]+$/i, '') + '.webp';
      console.log(`${apply ? 'convert' : 'would convert'} ${page.bookProjectId} p${page.pageNumber}: ${(original.length / 1024) | 0} KB -> ${(out.buffer.length / 1024) | 0} KB`);
      if (!apply) continue;
      await storeBookAsset(key, out.buffer, out.mimeType);
      const fresh = await prisma.bookPage.findUnique({ where: { id: page.id }, select: { sceneSpec: true } });
      // Only repoint if the page still uses the image we converted (not edited meanwhile).
      if ((fresh?.sceneSpec as any)?.imageKey !== scene.imageKey) continue;
      await prisma.bookPage.update({ where: { id: page.id }, data: { sceneSpec: { ...(fresh!.sceneSpec as any), imageKey: key, imageMimeType: out.mimeType } } });
    } catch (err) {
      failed += 1;
      console.warn(`failed ${page.bookProjectId} p${page.pageNumber}:`, err instanceof Error ? err.message : err);
    }
  }
  console.log(`${apply ? 'APPLIED' : 'DRY RUN'}: converted=${converted} skipped=${skipped} failed=${failed} saved=${((before - after) / 1048576).toFixed(1)} MB (${before ? Math.round((1 - after / before) * 100) : 0}%)`);
  await prisma.$disconnect();
}

main().catch((err) => { console.error(err); process.exit(1); });
