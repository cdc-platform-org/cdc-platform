// Run: node --test src/utils/__tests__/zipStore.test.ts (Node >= 22.18 strips TS types).
// zipStore: CRC-32 against the standard check value and a structurally valid archive (headers, sizes, offsets).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { buildZip, crc32 } from '../zipStore.ts';

test('computes the standard CRC-32 check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('local headers, central directory and end record point at each other', () => {
  const zip: Uint8Array = buildZip([{ name: 'a.dxf', content: 'AAA' }, { name: 'README.txt', content: 'გამარჯობა' }]);
  const view = new DataView(zip.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  const endAt = zip.length - 22;
  assert.equal(view.getUint32(endAt, true), 0x06054b50);
  assert.equal(view.getUint16(endAt + 10, true), 2);
  const centralAt = view.getUint32(endAt + 16, true);
  assert.equal(view.getUint32(centralAt, true), 0x02014b50);
  // The second local header sits right after the first (30 header + 5 name + 3 data bytes).
  const secondOffset = view.getUint32(centralAt + 46 + 5 + 42, true);
  assert.equal(secondOffset, 38);
  assert.equal(view.getUint32(secondOffset + 18, true), new TextEncoder().encode('გამარჯობა').length);
});

