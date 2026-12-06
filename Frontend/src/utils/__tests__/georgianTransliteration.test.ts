// Run: node --test src/utils/__tests__/georgianTransliteration.test.ts (Node >= 22.18 strips TS types).
// The cases are mirrored in Backend/src/routes/__tests__/certificateA4.test.ts so the preview shown before the download
// and the name the server prints agree.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { isValidEnglishName, transliterateGeorgian } from '../georgianTransliteration.ts';

test('transliterates a Georgian name the passport way', () => {
  assert.equal(transliterateGeorgian('ია თავდიშვილი'), 'Ia Tavdishvili');
  assert.equal(transliterateGeorgian('შოთა ჩხეიძე-წერეთელი ღვინაძე ჯაფარიძე ხარაიშვილი'), 'Shota Chkheidze-Tsereteli Ghvinadze Japaridze Kharaishvili');
});

test('accepts only Latin names the server accepts', () => {
  assert.equal(isValidEnglishName('Nino Beridze'), true);
  for (const bad of ['', 'ნინო', '<b>x</b>', 'A'.repeat(90)]) assert.equal(isValidEnglishName(bad), false);
});
