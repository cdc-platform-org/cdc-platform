// Run: node --test src/utils/__tests__/cncZipFiles.test.ts (Node >= 22.18 strips TS types).
// Photo to CNC DXF download archive: the .jpg goes into the .zip next to the DXF / SVG files, and the README text of
// every locale lists it (public/locales/<lang>/cncDxf.json zipReadme + zipContents + the JPG button label).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { buildZip } from '../zipStore.ts';
// @ts-expect-error TS5097: as above.
import { cncZipEntries, editedFilenames, jpgFilename } from '../cncZipFiles.ts';

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0];
const files = {
  dxf: '0\nEOF\n',
  dxfR12: '0\nEOF\n',
  svg: '<svg/>',
  jpg: Buffer.from(JPEG_HEAD).toString('base64'),
  filenames: { dxf: 'portrait-wood-150mm-R2000.dxf', dxfR12: 'portrait-wood-150mm-R12.dxf', svg: 'portrait-wood-150mm.svg', jpg: 'portrait-wood-150mm.jpg' },
};

/** Entry names from the archive's central directory. */
function zipNames(zip: Uint8Array): string[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const nameLen = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    names.push(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLen)));
    at += 46 + nameLen + extra + comment;
  }
  return names;
}

test('the .zip holds R2000, R12, SVG, JPG and README, and the JPG bytes are intact', () => {
  const entries = cncZipEntries(files, 'line 1\nline 2');
  const zip: Uint8Array = buildZip(entries);
  assert.deepEqual(zipNames(zip), ['portrait-wood-150mm-R2000.dxf', 'portrait-wood-150mm-R12.dxf', 'portrait-wood-150mm.svg', 'portrait-wood-150mm.jpg', 'README.txt']);
  const jpg = entries.find((e: { name: string }) => e.name.endsWith('.jpg'));
  assert.deepEqual([...(jpg!.content as Uint8Array)], JPEG_HEAD);
  assert.equal(entries.at(-1)!.content, 'line 1\r\nline 2'); // CRLF for Windows Notepad
});

test('an older server answer without a JPG still gives a valid archive, and the JPG name falls back to the SVG name', () => {
  const { jpg: _jpg, ...old } = files;
  void _jpg;
  assert.equal(cncZipEntries(old, 'r').some((e: { name: string }) => e.name.endsWith('.jpg')), false);
  assert.equal(jpgFilename({ ...old, filenames: { dxf: 'a.dxf', dxfR12: 'b.dxf', svg: 'x-150mm.svg' } }), 'x-150mm.jpg');
});

test('a cleaned-up set is named "-edited", so it never overwrites the first download', () => {
  assert.deepEqual(editedFilenames(files.filenames), {
    dxf: 'portrait-wood-150mm-edited-R2000.dxf', dxfR12: 'portrait-wood-150mm-edited-R12.dxf', svg: 'portrait-wood-150mm-edited.svg', jpg: 'portrait-wood-150mm-edited.jpg',
  });
  // An older answer without a JPG name: the JPG name still follows the (edited) SVG name.
  const old = editedFilenames({ dxf: 'a-R2000.dxf', dxfR12: 'a-R12.dxf', svg: 'a.svg' });
  assert.equal(old.jpg, undefined);
  assert.equal(jpgFilename({ ...files, filenames: old }), 'a-edited.jpg');
});

test('every locale README lists the .jpg file, and the JPG button and zip contents are translated', () => {
  const root = join(process.cwd(), 'public', 'locales');
  const langs = readdirSync(root).filter((l) => !l.startsWith('.'));
  assert.ok(langs.length >= 9, `expected 9 locales, found ${langs.length}`);
  for (const lang of langs) {
    const copy = JSON.parse(readFileSync(join(root, lang, 'cncDxf.json'), 'utf8')) as Record<string, string>;
    const readme = copy.zipReadme.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => ({ w: '150.0', h: '180.0', r2000: files.filenames.dxf, r12: files.filenames.dxfR12, svg: files.filenames.svg, jpg: files.filenames.jpg } as Record<string, string>)[k] ?? `{{${k}}}`);
    assert.ok(readme.includes('portrait-wood-150mm.jpg'), `${lang}: README does not list the .jpg`);
    assert.ok(!readme.includes('{{'), `${lang}: README has an unknown placeholder`);
    assert.match(copy.zipContents, /JPG/, `${lang}: zipContents does not mention the JPG`);
    assert.match(copy.downloadJpg, /\.jpg/, `${lang}: downloadJpg label missing`);
  }
});
