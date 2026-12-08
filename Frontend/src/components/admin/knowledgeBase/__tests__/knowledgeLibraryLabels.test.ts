// Run: node --test src/components/admin/knowledgeBase/__tests__/knowledgeLibraryLabels.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { embeddingText, filterOfView, inView, linkBadge, orderFolders, STATUS_LABEL, TYPE_LABEL, VISIBILITY_LABEL } from '../knowledgeLibraryLabels.ts';

const folder = (id: string, parentId: string | null, nameKa: string, sortOrder = 0) => ({ id, parentId, nameKa, sortOrder });
type Row = { folder: { id: string }; depth: number };

test('the folder tree lists parents before children, siblings by order then name, with the depth', () => {
  const rows = orderFolders([folder('c1', 'a', 'ბ-შვილი', 2), folder('b', null, 'ბ', 20), folder('a', null, 'ა', 10), folder('c2', 'a', 'ა-შვილი', 1), folder('g', 'c2', 'შვილიშვილი')]);
  assert.deepEqual(rows.map((r: Row) => `${r.folder.id}:${r.depth}`), ['a:0', 'c2:1', 'g:2', 'c1:1', 'b:0']);
});

test('a missing parent is a root, and a loop in the data never hangs, repeats or hides a folder', () => {
  const rows = orderFolders([folder('x', 'ghost', 'X'), folder('p', 'q', 'P'), folder('q', 'p', 'Q'), folder('self', 'self', 'S')]);
  const ids = rows.map((r: Row) => r.folder.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), ['p', 'q', 'self', 'x']);
});

test('every tab maps to the right API filter (INTERNAL is a visibility, not a status)', () => {
  assert.deepEqual(filterOfView('ALL'), {});
  assert.deepEqual(filterOfView('PUBLISHED'), { status: 'PUBLISHED' });
  assert.deepEqual(filterOfView('DRAFT'), { status: 'DRAFT' });
  assert.deepEqual(filterOfView('INTERNAL'), { visibility: 'INTERNAL' });
  assert.deepEqual(filterOfView('ARCHIVED'), { status: 'ARCHIVED' });
  // the trash has its own tab: "all" and INTERNAL never show it
  assert.equal(inView('ALL', { status: 'ARCHIVED' }), false);
  assert.equal(inView('INTERNAL', { status: 'ARCHIVED' }), false);
  assert.equal(inView('ALL', { status: 'DRAFT' }), true);
  assert.equal(inView('ARCHIVED', { status: 'ARCHIVED' }), true);
  assert.equal(inView('ARCHIVED', { status: 'PUBLISHED' }), false);
});

test('link badges: verified is green with the date, broken is red, unverified is gray, no links shows nothing', () => {
  assert.equal(linkBadge('verified', '2026-11-28T10:00:00Z').tone, 'green');
  assert.match(linkBadge('verified', '2026-11-28T10:00:00Z').text, /ბმული გადამოწმებულია/);
  assert.equal(linkBadge('broken', null).tone, 'red');
  assert.equal(linkBadge('unverified', null).tone, 'gray');
  assert.deepEqual(linkBadge('none', null), { text: '', tone: null });
});

test('embedding progress says when vectors are missing and what to do', () => {
  assert.equal(embeddingText({ total: 0, embedded: 0 }), 'ინდექსი ჯერ არ არის');
  assert.equal(embeddingText({ total: 4, embedded: 4 }), 'ვექტორები: 4/4');
  assert.match(embeddingText({ total: 4, embedded: 1 }), /1\/4.*ინდექსის განახლებას/);
});

test('every status, visibility and type has a label', () => {
  assert.equal(Object.keys(STATUS_LABEL).length, 3);
  assert.equal(Object.keys(VISIBILITY_LABEL).length, 2);
  assert.equal(Object.keys(TYPE_LABEL).length, 5);
});
