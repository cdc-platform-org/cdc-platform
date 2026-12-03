// Mock responder, lesson search and the chat transport's fallbacks.
import { mockRespond } from '../src/chat/mockResponder';
import { askTutor, chatEndpoint } from '../src/chat/client';
import { searchLessons } from '../src/lessons';
import { DEFAULT_SETTINGS } from '../src/shared/storage';

describe('searchLessons', () => {
  it('finds lessons by ka and en words, prefixes included', () => {
    expect(searchLessons('how to sort')[0].id).toBe('excel-04-sort');
    expect(searchLessons('დალაგ')[0].id).toBe('excel-04-sort');
    expect(searchLessons('დიაგრამა')[0].id).toBe('excel-05-column-chart');
    expect(searchLessons('x')).toEqual([]);
  });
  it('finds a Georgian verb form by its noun stem', () => {
    expect(searchLessons('როგორ გავამუქო ტექსტი').map((l) => l.id)).toContain('excel-03-bold-fill');
    expect(searchLessons('სვეტის შეჯამება')[0].id).toMatch(/autosum|sum-formula/);
  });
});

describe('mockRespond', () => {
  it('explains Excel error codes', () => {
    expect(mockRespond({ app: 'excel', lang: 'en', question: 'what is this', visibleError: '#DIV/0!' }).answer).toMatch(/division by zero/);
    expect(mockRespond({ app: 'excel', lang: 'ka', question: 'რა არის #NAME?' }).answer).toMatch(/#NAME\?/);
  });
  it('maps a how-to question to a lesson with Show me steps', () => {
    const r = mockRespond({ app: 'excel', lang: 'ka', question: 'როგორ შევკრიბო რიცხვები' });
    expect(r.showMe?.length).toBeGreaterThan(0);
    expect(r.showMe!.every((s) => s.target)).toBe(true);
    expect(r.mock).toBe(true);
  });
  it('says so when nothing matches', () => {
    expect(mockRespond({ app: 'word', lang: 'en', question: 'quantum physics' }).answer).toMatch(/start from zero/);
  });
});

describe('chat client', () => {
  const req = { app: 'excel' as const, lang: 'en' as const, question: 'sum a column' };
  it('accepts https or localhost only', () => {
    expect(chatEndpoint('https://api.x.ge/')).toBe('https://api.x.ge/api/office-tutor/chat');
    expect(chatEndpoint('http://localhost:4000')).toBe('http://localhost:4000/api/office-tutor/chat');
    expect(chatEndpoint('http://evil.ge')).toBeNull();
    expect(chatEndpoint('')).toBeNull();
  });
  it('uses the mock without backend settings and never fetches', async () => {
    const f = vi.fn();
    const r = await askTutor(req, DEFAULT_SETTINGS, f as unknown as typeof fetch);
    expect(r.ok && r.response.mock).toBe(true);
    expect(f).not.toHaveBeenCalled();
  });
  const settings = { ...DEFAULT_SETTINGS, apiBaseUrl: 'https://api.x.ge', apiToken: 't' };
  const reply = (status: number, body?: unknown) => vi.fn(async () => new Response(body ? JSON.stringify(body) : null, { status })) as unknown as typeof fetch;
  it('server flag off (503) falls back to the mock', async () => {
    const r = await askTutor(req, settings, reply(503));
    expect(r.ok && r.response.mock).toBe(true);
  });
  it('maps 429/401 and passes data through', async () => {
    expect(await askTutor(req, settings, reply(429))).toEqual({ ok: false, error: 'limit' });
    expect(await askTutor(req, settings, reply(401))).toEqual({ ok: false, error: 'auth' });
    const ok = await askTutor(req, settings, reply(200, { data: { answer: 'Use AutoSum', cached: false } }));
    expect(ok).toEqual({ ok: true, response: { answer: 'Use AutoSum' } });
  });
});

describe('beginner path', () => {
  it('"teach me from 0, simple tasks" gets an ordered path with Show me, not a miss', () => {
    const r = mockRespond({ app: 'excel', lang: 'ka', question: 'მასწავლე 0 დან, მომეცი მარტივი დავალებები' });
    expect(r.answer).toMatch(/1\. /);
    expect(r.answer).toMatch(/AutoSum/);
    expect(r.showMe?.length).toBeGreaterThan(0);
  });
});
