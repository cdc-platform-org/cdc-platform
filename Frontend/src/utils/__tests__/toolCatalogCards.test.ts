// Run: node --test src/utils/__tests__/toolCatalogCards.test.ts (Node >= 22.18 strips TS types).
// The "AI agents" and "Chatbot builder" store cards have their own catalog rows: one can be hidden alone, empty fields still come
// from the shared "enterprise-ai" row, and hiding that shared row still hides both (the stricter status wins).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

type Resolve = (specifier: string, context: unknown) => unknown;
// registerHooks exists in Node >= 22.15; this repo's @types/node predates it, hence the narrow cast.
const { registerHooks } = nodeModule as unknown as { registerHooks: (hooks: { resolve: (specifier: string, context: unknown, next: Resolve) => unknown }) => void };
// toolCatalog.ts imports its helpers without a file extension (Next resolves that); plain Node needs ".ts" added.
registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context);
    } catch (error) {
      if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier)) return next(`${specifier}.ts`, context);
      throw error;
    }
  },
});
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
const { cardCatalogEntry, isHiddenAdminOnly } = (await import('../toolCatalog.ts')) as typeof import('../toolCatalog');

const shared = { slug: 'enterprise-ai', status: 'ACTIVE' as const, titleKa: 'Enterprise AI', descriptionKa: 'საერთო აღწერა', featuresKa: ['ა', 'ბ'] };

test('a hidden "ai-agents" row hides that card only; its empty fields come from the shared row', () => {
  const tools = [shared, { slug: 'ai-agents', status: 'DISABLED' as const, titleKa: 'AI აგენტები', featuresKa: [] as string[] }, { slug: 'chatbot-builder', status: 'ACTIVE' as const }];
  const agents = cardCatalogEntry(tools, 'ai-agents')!;
  assert.equal(agents.status, 'DISABLED');
  assert.equal(agents.titleKa, 'AI აგენტები');
  assert.equal(agents.descriptionKa, 'საერთო აღწერა');
  assert.deepEqual(agents.featuresKa, ['ა', 'ბ']);
  assert.equal(cardCatalogEntry(tools, 'chatbot-builder')!.status, 'ACTIVE');
});

test('hiding or drafting the shared row still applies to both cards; other tools read only their own row', () => {
  const hidden = [{ ...shared, status: 'DISABLED' as const }, { slug: 'ai-agents', status: 'ACTIVE' as const }];
  assert.equal(cardCatalogEntry(hidden, 'ai-agents')!.status, 'DISABLED');
  assert.equal(cardCatalogEntry(hidden, 'chatbot-builder')!.status, 'DISABLED');
  const draft = [{ ...shared, status: 'ADMIN_ONLY' as const }];
  assert.equal(isHiddenAdminOnly(draft, 'ai-agents', false), true);
  assert.equal(isHiddenAdminOnly(draft, 'ai-agents', true), false);
  assert.equal(cardCatalogEntry(hidden, 'design-studio'), undefined);
  assert.equal(cardCatalogEntry([{ slug: 'design-studio', status: 'COMING_SOON' as const, sortOrder: 3 }], 'design-studio')!.sortOrder, 3);
});

test('a cover is one unit, the store order is never inherited, and an odd status string ranks as active', () => {
  const parent = { ...shared, imageUrl: 'ka-shared.jpg', imageUrlEn: 'en-shared.jpg', sortOrder: 5 };
  const ownKaOnly = cardCatalogEntry([parent, { slug: 'chatbot-builder', status: 'ACTIVE' as const, imageUrl: 'ka-own.jpg' }], 'chatbot-builder')!;
  assert.equal(ownKaOnly.imageUrl, 'ka-own.jpg');
  assert.equal(ownKaOnly.imageUrlEn, undefined); // EN then falls back to this row's own KA picture, never the shared EN banner
  assert.equal(ownKaOnly.sortOrder, undefined);
  const noCover = cardCatalogEntry([parent, { slug: 'ai-agents', status: 'ACTIVE' as const }], 'ai-agents')!;
  assert.equal(noCover.imageUrlEn, 'en-shared.jpg');
  const odd = cardCatalogEntry([{ ...shared, status: 'toString' as never }, { slug: 'ai-agents', status: 'DISABLED' as const }], 'ai-agents')!;
  assert.equal(odd.status, 'DISABLED');
});
