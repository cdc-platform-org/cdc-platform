// Unit tests for the Simli session-token service: the API key must go only
// in the request header, never come back to callers, and every failure mode
// must map to a clean SimliError (no upstream body leaked).
describe('createAvatarSession', () => {
  const realFetch = global.fetch;

  afterEach(() => {
    global.fetch = realFetch;
    jest.resetModules();
  });

  function load(env: { key?: string; face?: string }) {
    jest.resetModules();
    jest.doMock('../../utils/env', () => ({ SIMLI_API_KEY: env.key ?? '', SIMLI_FACE_ID: env.face ?? '' }));
    return require('../liveAvatar/simliSession') as typeof import('../liveAvatar/simliSession');
  }

  it('answers 501 when the key or face id is missing', async () => {
    const mod = load({ key: 'k' });
    expect(mod.isSimliConfigured()).toBe(false);
    await expect(mod.createAvatarSession()).rejects.toMatchObject({ name: 'SimliError', status: 501 });
  });

  it('sends the key as a header, the face id in the body, and returns only the token + limits', async () => {
    const mod = load({ key: 'secret-key', face: 'face-1' });
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ session_token: 'tok-123' }) });
    global.fetch = fetchMock as unknown as typeof fetch;

    const session = await mod.createAvatarSession();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.simli.ai/compose/token');
    expect(init.headers['x-simli-api-key']).toBe('secret-key');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ faceId: 'face-1', maxIdleTime: 75, maxSessionLength: 300, audioInputFormat: 'pcm16' });
    expect(body).not.toHaveProperty('apiKey');
    expect(session).toEqual({ sessionToken: 'tok-123', maxIdleSeconds: 75, maxSessionSeconds: 300 });
    expect(JSON.stringify(session)).not.toContain('secret-key');
  });

  it('maps an upstream error to SimliError without leaking the response body', async () => {
    const mod = load({ key: 'k', face: 'f' });
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 402, text: async () => 'account acme-corp out of minutes' }) as unknown as typeof fetch;
    const err = (await mod.createAvatarSession().then(
      () => null,
      (e: unknown) => e
    )) as Error | null;
    expect(err).toMatchObject({ name: 'SimliError', status: 502 });
    expect(err?.message).not.toContain('acme-corp');
  });

  it('passes a 429 through and rejects a response with no token', async () => {
    const mod = load({ key: 'k', face: 'f' });
    global.fetch = jest.fn().mockResolvedValueOnce({ ok: false, status: 429 }).mockResolvedValueOnce({ ok: true, json: async () => ({}) }) as unknown as typeof fetch;
    await expect(mod.createAvatarSession()).rejects.toMatchObject({ status: 429 });
    await expect(mod.createAvatarSession()).rejects.toMatchObject({ status: 502 });
  });
});
