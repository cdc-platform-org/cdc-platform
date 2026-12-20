// Run: node --test src/components/admin/knowledgeBase/__tests__/lifecycleLabels.test.ts (Node >= 22.18 strips TS types).
// The trash details, version badge, freshness summary and upload outcome of the versioned knowledge library.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { freshnessSummary, isVideoPlatformUrl, trashInfoLines, uploadOutcomeText, versionBadge } from '../knowledgeLibraryLabels.ts';

const trashed = { status: 'ARCHIVED' as const, trashedReason: 'ჩანაცვლდა განახლებული ვერსიით', trashedAt: '2026-12-18T10:00:00Z', lastCheckedAt: '2026-12-17T10:00:00Z', supersededBy: { title: 'HTML საფუძვლები', version: 2 } };

test('the trash says why, since when, what replaced it and when the source was last checked', () => {
  const lines = trashInfoLines(trashed, 'en-US');
  assert.equal(lines[0], 'მიზეზი: ჩანაცვლდა განახლებული ვერსიით');
  assert.match(lines[1], /^ურნაში გადავიდა: 12\/18\/2026$/);
  assert.equal(lines[2], 'ჩაანაცვლა: „HTML საფუძვლები“ (ვერსია 2)');
  assert.match(lines[3], /^წყაროს ბოლო შემოწმება: 12\/17\/2026$/);
});

test('a dead-link and an old trash entry without a reason still say something; outside the trash nothing is shown', () => {
  assert.deepEqual(trashInfoLines({ ...trashed, trashedReason: 'ბმული აღარ არის ხელმისაწვდომი (404)', supersededBy: null, trashedAt: null, lastCheckedAt: null }), ['მიზეზი: ბმული აღარ არის ხელმისაწვდომი (404)']);
  assert.deepEqual(trashInfoLines({ ...trashed, trashedReason: null, supersededBy: null, trashedAt: null, lastCheckedAt: null }), ['მიზეზი: მიზეზი მითითებული არ არის']);
  assert.deepEqual(trashInfoLines({ ...trashed, status: 'PUBLISHED' }), []);
});

test('only a replaced document carries a version badge', () => {
  assert.equal(versionBadge(1), null);
  assert.equal(versionBadge(undefined), null);
  assert.equal(versionBadge(3), 'ვერსია 3');
});

test('a video page origin is recognised, so the admin card never links it', () => {
  for (const url of ['https://www.youtube.com/watch?v=abc', 'https://youtu.be/abc', 'https://m.youtube.com/watch?v=1', 'https://player.vimeo.com/video/1', 'https://www.tiktok.com/@x/video/1']) assert.equal(isVideoPlatformUrl(url), true, url);
  for (const url of ['https://nextjs.org/docs', 'https://notyoutube.com/x', null, 'not a url']) assert.equal(isVideoPlatformUrl(url), false, String(url));
});

test('the freshness summary names broken links, trashed documents with their reason and new versions', () => {
  assert.deepEqual(freshnessSummary({ checked: 0, broken: [] }), { tone: 'ok', text: 'შესამოწმებელი ბმულიანი დოკუმენტი არ არის.' });
  assert.deepEqual(freshnessSummary({ checked: 2, broken: [], updated: [] }), { tone: 'ok', text: 'შემოწმდა 2 დოკუმენტი. ყველა ბმული მუშაობს.' });
  const r = freshnessSummary({
    checked: 3,
    broken: [{ sourceFilename: 'a.md' }, { sourceFilename: 'a.md' }],
    trashedDetails: [{ sourceFilename: 'a.md', reason: 'ბმული აღარ არის ხელმისაწვდომი (404)' }],
    updated: [{ sourceFilename: 'b.md', version: 2 }],
  });
  assert.equal(r.tone, 'warn');
  assert.equal(r.text, 'შემოწმდა 3 დოკუმენტი. გაფუჭებული ბმული: a.md. ურნაში გადავიდა: a.md (ბმული აღარ არის ხელმისაწვდომი (404)). წყარო შეიცვალა - ახალი ვერსია მოლოდინშია: b.md (ვერსია 2).');
});

test('with the problem queue the message only counts the problems (listed in their own block) and does not warn about them', () => {
  const queued = freshnessSummary({ checked: 4, broken: [{ sourceFilename: 'a.md' }], issues: { open: 2 } });
  assert.deepEqual(queued, { tone: 'ok', text: 'შემოწმდა 4 დოკუმენტი. პრობლემური მასალები: 2 - იხილეთ ქვემოთ და გადაწყვიტეთ, რა გადავიდეს ურნაში.' });
  assert.equal(freshnessSummary({ checked: 4, broken: [], issues: { open: 0 } }).text, 'შემოწმდა 4 დოკუმენტი. პრობლემური მასალა არ მოიძებნა.');
  assert.equal(freshnessSummary({ checked: 1, broken: [], issues: { open: 0 }, trashedDetails: [{ sourceFilename: 'v1.md', reason: 'ჩანაცვლდა განახლებული ვერსიით' }] }).tone, 'warn');
});

test('a re-upload says whether it was the same text or a new version', () => {
  assert.equal(uploadOutcomeText('plan.md', { outcome: 'DUPLICATE', version: 1 }), 'ტექსტი იგივეა - ახალი ვერსია არ შეიქმნა: plan.md.');
  assert.match(uploadOutcomeText('plan.md', { outcome: 'NEW_VERSION', version: 2 }), /ვერსია 2.*ჩანაცვლდა განახლებული ვერსიით/);
  assert.equal(uploadOutcomeText('plan.md', {}), 'აიტვირთა: plan.md.');
});
