import { randomUUID } from 'crypto';
import { buildPassportCode, resolveUserIdFromPassportCode } from '../passportCode';

// The whole point of the opaque code: it must not be computable from a user id
// (which used to be public on the course leaderboard) without the server secret.
describe('passport codes', () => {
  test('round-trips the user id and is stable for the same user', () => {
    for (let i = 0; i < 25; i++) {
      const id = randomUUID();
      const code = buildPassportCode(id);
      expect(code).toMatch(/^CDC-PASS-[0-9A-F]{32}$/);
      expect(buildPassportCode(id)).toBe(code);
      expect(resolveUserIdFromPassportCode(code)).toBe(id);
      expect(resolveUserIdFromPassportCode(code.toLowerCase().replace('cdc-pass-', 'CDC-PASS-'))).toBe(id);
    }
  });

  test('the code does not contain or equal the id-derived value of the old scheme', () => {
    const id = randomUUID();
    const oldStyle = `CDC-PASS-${id.replace(/-/g, '').toUpperCase()}`;
    expect(buildPassportCode(id)).not.toBe(oldStyle);
    expect(buildPassportCode(id)).not.toContain(id.replace(/-/g, '').toUpperCase().slice(0, 12));
  });

  test('an old user-id-derived code resolves to a different id, never to its user', () => {
    const id = randomUUID();
    const oldStyle = `CDC-PASS-${id.replace(/-/g, '').toUpperCase()}`;
    expect(resolveUserIdFromPassportCode(oldStyle)).not.toBe(id);
  });

  test('different users get different codes', () => {
    expect(new Set(Array.from({ length: 50 }, () => buildPassportCode(randomUUID()))).size).toBe(50);
  });

  test.each([
    'CDC-PASS-123456789A', // legacy 10-hex short link
    'CDC-PASS-',
    'CDC-PASS-ZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZZ',
    `CDC-PASS-${'A'.repeat(31)}`,
    `CDC-PASS-${'A'.repeat(33)}`,
    `cdc-other-${'A'.repeat(32)}`,
    `${'A'.repeat(32)}`,
    '',
  ])('malformed code %p is rejected without a lookup id', (code) => {
    expect(resolveUserIdFromPassportCode(code)).toBeNull();
  });

  test('refuses to build a code for a non-UUID id instead of weakening it', () => {
    expect(() => buildPassportCode('admin-1')).toThrow();
  });

  test('a weak dedicated secret is refused at startup, a long one is accepted', () => {
    const previous = process.env.PASSPORT_CODE_SECRET;
    try {
      process.env.PASSPORT_CODE_SECRET = 'too-short';
      jest.isolateModules(() => { expect(() => require('../../utils/env')).toThrow(/PASSPORT_CODE_SECRET/); });
      process.env.PASSPORT_CODE_SECRET = 'x'.repeat(32);
      jest.isolateModules(() => { expect(require('../../utils/env').PASSPORT_CODE_SECRET).toBe('x'.repeat(32)); });
    } finally {
      if (previous === undefined) delete process.env.PASSPORT_CODE_SECRET; else process.env.PASSPORT_CODE_SECRET = previous;
    }
  });

  test('codes depend on the secret: another secret cannot resolve them', () => {
    const id = randomUUID();
    const code = buildPassportCode(id);
    let other: typeof import('../passportCode') | undefined;
    jest.isolateModules(() => {
      jest.doMock('../../utils/env', () => ({ PASSPORT_CODE_SECRET: 'a-different-secret' }));
      other = require('../passportCode');
    });
    expect(other!.resolveUserIdFromPassportCode(code)).not.toBe(id);
    expect(other!.buildPassportCode(id)).not.toBe(code);
  });
});
