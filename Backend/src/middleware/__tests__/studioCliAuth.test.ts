// Studio pipeline CLI token auth: valid token passes as SUPER_ADMIN, a wrong
// token or an unset/short env var falls through to the JWT check (401).
import { NextFunction, Request, Response } from 'express';
import { isValidStudioCliToken, studioAdminOrCliAuth } from '../studioCliAuth';

const TOKEN = 'a'.repeat(20) + 'B7xQ2mK9pL4vR8sT1wY6zC3d'; // 44 chars

function call(authorization?: string) {
  const req = { headers: authorization ? { authorization } : {} } as unknown as Request;
  const res = { locals: {} as Record<string, unknown>, statusCode: 200, body: undefined as unknown } as unknown as Response & { body: unknown };
  (res as unknown as { status: (c: number) => Response }).status = (c: number) => {
    res.statusCode = c;
    return res;
  };
  (res as unknown as { json: (b: unknown) => Response }).json = (b: unknown) => {
    res.body = b;
    return res;
  };
  const next = jest.fn() as unknown as NextFunction & jest.Mock;
  return { req, res, next };
}

async function run(authorization?: string) {
  const ctx = call(authorization);
  await studioAdminOrCliAuth(ctx.req, ctx.res, ctx.next);
  return ctx;
}

const saved = process.env.STUDIO_CLI_TOKEN;
afterEach(() => {
  if (saved === undefined) delete process.env.STUDIO_CLI_TOKEN;
  else process.env.STUDIO_CLI_TOKEN = saved;
});

describe('isValidStudioCliToken', () => {
  it('accepts only an exact match of a long enough configured token', () => {
    expect(isValidStudioCliToken(TOKEN, TOKEN)).toBe(true);
    expect(isValidStudioCliToken(TOKEN + 'x', TOKEN)).toBe(false);
    expect(isValidStudioCliToken('short', 'short')).toBe(false);
    expect(isValidStudioCliToken(TOKEN, '')).toBe(false);
    expect(isValidStudioCliToken(undefined, TOKEN)).toBe(false);
  });
});

describe('studioAdminOrCliAuth', () => {
  it('lets a valid CLI token through as SUPER_ADMIN', async () => {
    process.env.STUDIO_CLI_TOKEN = TOKEN;
    const { req, res, next } = await run(`Bearer ${TOKEN}`);
    expect(next).toHaveBeenCalledWith();
    expect(req.adminRole).toBe('SUPER_ADMIN');
    expect(res.locals.studioCli).toBe(true);
  });

  it('rejects a wrong token with 401', async () => {
    process.env.STUDIO_CLI_TOKEN = TOKEN;
    const { res, next } = await run(`Bearer ${TOKEN.slice(0, -1)}X`);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('ignores the token entirely when the env var is unset', async () => {
    delete process.env.STUDIO_CLI_TOKEN;
    const { res, next } = await run(`Bearer ${TOKEN}`);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('ignores a configured token shorter than 32 characters', async () => {
    process.env.STUDIO_CLI_TOKEN = 'too-short-token';
    const { res, next } = await run('Bearer too-short-token');
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  it('requires some Authorization header', async () => {
    process.env.STUDIO_CLI_TOKEN = TOKEN;
    const { res } = await run();
    expect(res.statusCode).toBe(401);
  });
});
