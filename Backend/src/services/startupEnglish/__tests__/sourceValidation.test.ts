// Startup English sources: the "alive and open" link check (fetch injected - no network) and the catalogue's own rules.
import { CURRICULUM } from '../curriculum';
import { checkSourceLink, checkSources } from '../linkCheck';
import { ragEntries } from '../seed';
import { COURSE_SOURCES, sourceByKey } from '../sources';

const lands = (url: string) => async () => ({ finalUrl: new URL(url) });

describe('checkSourceLink', () => {
  it('accepts an https page that answers', async () => {
    expect((await checkSourceLink('https://example.org/guide', lands('https://example.org/guide'))).ok).toBe(true);
  });

  it('refuses a non-https link without fetching it', async () => {
    const fetcher = jest.fn();
    expect((await checkSourceLink('http://example.org/guide', fetcher)).ok).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(['/login', '/sign-in/', '/subscribe', '/paywall'])('treats a redirect to %s as closed', async (path) => {
    const result = await checkSourceLink('https://example.org/guide', lands(`https://example.org${path}`));
    expect(result).toMatchObject({ ok: false, reason: expect.stringContaining('sign-in or subscribe') });
  });

  it('reports a failed request (404, timeout) as broken', async () => {
    const result = await checkSourceLink('https://example.org/gone', async () => { throw new Error('HTTP 404'); });
    expect(result).toMatchObject({ ok: false, reason: 'HTTP 404' });
  });

  it('checks a video through oEmbed, because a removed video still answers 200', async () => {
    const fetcher = jest.fn(async (url: string) => ({ finalUrl: new URL(url) }));
    await checkSourceLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ', fetcher);
    expect(fetcher.mock.calls[0][0]).toContain('https://www.youtube.com/oembed?');
  });

  it('retries once before calling a link broken, and skips records without a link', async () => {
    const check = jest.fn()
      .mockResolvedValueOnce({ ok: false, reason: 'hiccup', checkedAt: new Date() })
      .mockResolvedValue({ ok: true, reason: null, checkedAt: new Date() });
    const source = COURSE_SOURCES[0];
    const result = await checkSources([source, { ...source, key: 'internal', url: null }], check);
    expect(result.get(source.key)?.ok).toBe(true);
    expect(result.has('internal')).toBe(false);
    expect(check).toHaveBeenCalledTimes(2);
  });
});

describe('source catalogue', () => {
  const lessons = CURRICULUM.flatMap((m) => m.lessons);

  it('has unique keys and the required metadata on every record', () => {
    const entries = ragEntries();
    expect(new Set(entries.map((e) => e.source.key)).size).toBe(entries.length);
    for (const { source, text } of entries) {
      expect(source.title).toBeTruthy();
      expect(['article', 'video', 'image', 'quiz_bank']).toContain(source.sourceType);
      expect(source.moduleSlug).toBeTruthy();
      if (source.sourceType !== 'quiz_bank') expect(source.url).toMatch(/^https:\/\//);
      expect(text.length).toBeGreaterThan(40);
    }
  });

  it('gives every lesson known sources and a self-check', () => {
    expect(CURRICULUM).toHaveLength(7);
    for (const module of CURRICULUM) {
      expect(module.lessons.length).toBeGreaterThanOrEqual(2);
      expect(module.lessons.length).toBeLessThanOrEqual(3);
    }
    for (const lesson of lessons) {
      expect(lesson.sources.length).toBeGreaterThan(0);
      for (const key of lesson.sources) expect(sourceByKey.get(key)?.url).toBeTruthy();
      expect(lesson.quiz.length).toBeGreaterThan(0);
      expect(lesson.antiPatterns.length).toBeGreaterThan(0);
      expect(lesson.taskKa).toBeTruthy();
    }
  });
});
