// Run: node --test src/components/home/studyGroups/__tests__/pendingIntent.test.ts (Node >= 22.18 strips TS types).
// A Facebook / GitHub sign-in leaves the page, so the homepage onboarding keeps "what the visitor was doing" in
// sessionStorage and resumes it on return: it must survive exactly one read, expire, and never resume garbage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { clearPendingIntent, PENDING_TTL_MS, savePendingIntent, takePendingIntent } from '../links.ts';

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); }, data };
}

test('a saved intent is returned once, then gone', () => {
  const s = memoryStorage();
  savePendingIntent({ intent: 'join', code: ' abc-2345 ' }, s, 1000);
  assert.deepEqual(takePendingIntent(s, 2000), { intent: 'join', code: 'ABC2345' });
  assert.equal(takePendingIntent(s, 2001), null);
  savePendingIntent({ intent: 'create', role: 'parent' }, s, 1000);
  assert.deepEqual(takePendingIntent(s, 1500), { intent: 'create', role: 'parent' });
  s.setItem('cdc-study-group-pending', JSON.stringify({ intent: 'create', role: 'admin', at: 1 }));
  assert.deepEqual(takePendingIntent(s, 2), { intent: 'create', role: 'teacher' });
});

test('an old intent expires and is removed', () => {
  const s = memoryStorage();
  savePendingIntent({ intent: 'create', role: 'teacher' }, s, 0);
  assert.equal(takePendingIntent(s, PENDING_TTL_MS + 1), null);
  assert.equal(s.data.size, 0);
});

test('clearPendingIntent drops it (email / Google sign-in resumes in memory instead)', () => {
  const s = memoryStorage();
  savePendingIntent({ intent: 'create', role: 'teacher' }, s, 0);
  clearPendingIntent(s);
  assert.equal(takePendingIntent(s, 1), null);
});

test('garbage, implausible codes and a missing storage resume nothing', () => {
  const s = memoryStorage();
  s.setItem('cdc-study-group-pending', '{not json');
  assert.equal(takePendingIntent(s, 1), null);
  s.setItem('cdc-study-group-pending', JSON.stringify({ intent: 'join', code: '--', at: 1 }));
  assert.equal(takePendingIntent(s, 2), null);
  s.setItem('cdc-study-group-pending', JSON.stringify({ intent: 'delete-everything', at: 1 }));
  assert.equal(takePendingIntent(s, 2), null);
  assert.equal(takePendingIntent(null, 2), null);
  assert.doesNotThrow(() => savePendingIntent({ intent: 'create', role: 'teacher' }, null, 0));
});
