// Run: node --test src/utils/__tests__/standaloneHosts.test.ts (Node >= 22.18 strips TS types).
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { isCncDxfHost, normalizeHost, parseHosts } from '../standaloneHosts.ts';

test('unset or empty env falls back to dxf.cdc.org.ge', () => {
  assert.deepEqual(parseHosts(undefined), ['dxf.cdc.org.ge']);
  assert.deepEqual(parseHosts(' , '), ['dxf.cdc.org.ge']);
});

test('comma-separated hosts are trimmed, lowercased and stripped of scheme and port', () => {
  assert.deepEqual(parseHosts('dxf.cdc.org.ge, https://CleanDXF.com:443/ '), ['dxf.cdc.org.ge', 'cleandxf.com']);
  assert.equal(normalizeHost('DXF.cdc.org.ge.'), 'dxf.cdc.org.ge');
});

test('standalone hosts match exactly, with www and port, and dxf.localhost for local testing', () => {
  const hosts = parseHosts('dxf.cdc.org.ge,cleandxf.com');
  assert.equal(isCncDxfHost('dxf.cdc.org.ge', hosts), true);
  assert.equal(isCncDxfHost('dxf.cdc.org.ge:443', hosts), true);
  assert.equal(isCncDxfHost('www.cleandxf.com', hosts), true);
  assert.equal(isCncDxfHost('dxf.localhost:3000', hosts), true);
});

test('the main site and look-alike hosts are not standalone', () => {
  const hosts = parseHosts(undefined);
  assert.equal(isCncDxfHost('www.cdc.org.ge', hosts), false);
  assert.equal(isCncDxfHost('cdc.org.ge', hosts), false);
  assert.equal(isCncDxfHost('evil-dxf.cdc.org.ge', hosts), false);
  assert.equal(isCncDxfHost('dxf.cdc.org.ge.evil.com', hosts), false);
  assert.equal(isCncDxfHost(null, hosts), false);
});
