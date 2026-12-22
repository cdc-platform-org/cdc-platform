// Run: node --test src/components/videoTutorials/__tests__/overlayCues.test.ts (Node >= 22.18 strips TS types).
// Which caption / callout card is on screen at a second of the video, and the remembered CC choice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { calloutAt, captionAt, readCaptionsOn, saveCaptionsOn } from '../overlayCues.ts';

const ka = [{ start: 0, end: 2, text: 'ერთი' }, { start: 2.3, end: 5, text: 'ორი' }, { start: 9, end: 11, text: 'სამი' }];
const en = [{ start: 0, end: 3, text: 'one' }, { start: 3.3, end: 8, text: 'two' }];
const at = (cues: typeof ka, time: number) => captionAt(cues, time)?.text ?? null;

test('the caption of a second: starts on time, ends on time, holds over the short breath between two lines', () => {
  assert.equal(at(ka, 0), 'ერთი');
  assert.equal(at(ka, 1.99), 'ერთი');
  assert.equal(at(ka, 2.1), 'ერთი'); // the 0.3 s pause: no blinking
  assert.equal(at(ka, 2.3), 'ორი');
  assert.equal(at(ka, 5), null); // a real gap
  assert.equal(at(ka, 8.99), null);
  assert.equal(at(ka, 9), 'სამი');
});

test('no captions, and seconds outside the video, simply show nothing', () => {
  assert.equal(captionAt(undefined, 3), null);
  assert.equal(captionAt([], 3), null);
  assert.equal(at([{ start: 4, end: 5, text: 'late' }], 1), null);
  for (const time of [-1, 11, 9999, Infinity, NaN]) assert.equal(at(ka, time), null, String(time));
});

test('a language switch at the same second reads the other list', () => {
  assert.equal(at(ka, 2.5), 'ორი');
  assert.equal(at(en, 2.5), 'one');
  assert.equal(at(en, 9.5), null); // past the end of a shorter translation
});

test('finds the right line in a long lesson', () => {
  const long = Array.from({ length: 320 }, (_, i) => ({ start: i * 3, end: i * 3 + 2.7, text: String(i) }));
  for (const i of [0, 1, 159, 318, 319]) assert.equal(captionAt(long, i * 3 + 1)?.text, String(i));
});

test('callout cards: only within their own time, the end belongs to the next one', () => {
  const card = (start: number, end: number) => ({ start, end, kind: 'term' as const, title: 't', text: 'x' });
  const cards = [card(5, 13), card(13, 21), card(40, 48)];
  assert.deepEqual([0, 5, 12.9, 13, 21, 40, 48, NaN].map((s) => calloutAt(cards, s)), [-1, 0, 0, 1, -1, 2, -1, -1]);
  assert.equal(calloutAt(undefined, 5), -1);
  assert.equal(calloutAt([], 5), -1);
});

test('captions are on by default; turning them off is remembered; blocked storage never throws', () => {
  const data = new Map<string, string>();
  const store = () => ({ getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } });
  assert.equal(readCaptionsOn(store), true);
  saveCaptionsOn(false, store);
  assert.equal(readCaptionsOn(store), false);
  saveCaptionsOn(true, store);
  assert.equal(readCaptionsOn(store), true);
  const blocked = () => { throw new Error('denied'); };
  assert.equal(readCaptionsOn(blocked), true);
  saveCaptionsOn(false, blocked);
});
