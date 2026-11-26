/**
 * A whole class logs in and chats from ONE shared school IP. These tests pin
 * the 2026-11-25 fix: login is limited per IP+email (plus a high per-IP
 * ceiling), so the 11th student is no longer locked out, while one account
 * still can't be brute-forced past 10 attempts.
 */
import type { Request, Response, NextFunction } from 'express';

jest.mock('../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../../services/account/sessionAnomalyService', () => ({ recordLoginEvent: jest.fn() }));

import { loginRateLimit, loginIpRateLimit } from '../auth/shared';

function hit(mw: (req: Request, res: Response, next: NextFunction) => unknown, email: string, ip = '203.0.113.7'): boolean {
  let passed = false;
  const res = { status: () => ({ json: () => undefined }), setHeader: () => undefined } as unknown as Response;
  mw({ ip, body: { email } } as unknown as Request, res, () => { passed = true; });
  return passed;
}

describe('classroom login limits (shared IP)', () => {
  it('lets 30 different students log in from one IP', () => {
    for (let i = 0; i < 30; i++) {
      expect(hit(loginIpRateLimit, `student${i}@school.ge`)).toBe(true);
      expect(hit(loginRateLimit, `student${i}@school.ge`)).toBe(true);
    }
  });

  it('still blocks the 11th attempt on the same account', () => {
    const results = Array.from({ length: 11 }, () => hit(loginRateLimit, 'victim@school.ge', '198.51.100.9'));
    expect(results.slice(0, 10).every(Boolean)).toBe(true);
    expect(results[10]).toBe(false);
  });
});
