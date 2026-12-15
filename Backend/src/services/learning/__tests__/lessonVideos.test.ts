// Per-language lesson videos: one language never replaces the other, and hand uploads stay predictable.
import { allLessonVideoIds, lessonVideoIds, withGeneratedVideo, withReplacedDefault } from '../lessonVideos';

const empty = { bunnyVideoId: null, generatedContent: null };
const apply = (lesson: { bunnyVideoId: string | null; generatedContent?: unknown }, language: 'ka' | 'en', id: string) => {
  const next = withGeneratedVideo(lesson, language, id);
  return { bunnyVideoId: next.bunnyVideoId, generatedContent: next.generatedContent, becomesDefault: next.becomesDefault };
};

it('keeps both languages, whichever is generated first', () => {
  const ka = apply(empty, 'ka', 'ka1');
  const both = apply(ka, 'en', 'en1');
  expect(both.becomesDefault).toBe(false);
  expect(both.bunnyVideoId).toBe('ka1');
  expect(lessonVideoIds(both)).toEqual({ ka: 'ka1', en: 'en1' });

  const enFirst = apply(empty, 'en', 'en1');
  expect(lessonVideoIds(enFirst)).toEqual({ en: 'en1' });
  const then = apply(enFirst, 'ka', 'ka1');
  expect(then.bunnyVideoId).toBe('en1');
  expect(lessonVideoIds(then)).toEqual({ ka: 'ka1', en: 'en1' });
});

it('counts a hand-uploaded video as Georgian, so English is added beside it', () => {
  const lesson = { bunnyVideoId: 'upload', generatedContent: { en: { quiz: [1] } } };
  expect(lessonVideoIds(lesson)).toEqual({ ka: 'upload' });
  const next = apply(lesson, 'en', 'en1');
  expect(next.bunnyVideoId).toBe('upload');
  expect(lessonVideoIds(next)).toEqual({ ka: 'upload', en: 'en1' });
  expect((next.generatedContent as any).en.quiz).toEqual([1]);
});

it('moves the default when its own language is regenerated', () => {
  const next = apply(apply(empty, 'ka', 'ka1'), 'ka', 'ka2');
  expect(next.bunnyVideoId).toBe('ka2');
  expect(lessonVideoIds(next)).toEqual({ ka: 'ka2' });
});

it('a hand upload replaces the Georgian video and keeps the English one', () => {
  const both = apply(apply(empty, 'ka', 'ka1'), 'en', 'en1');
  const next = withReplacedDefault(both, 'upload');
  expect(next.replaced).toEqual(['ka1']);
  expect(lessonVideoIds({ bunnyVideoId: 'upload', generatedContent: next.generatedContent })).toEqual({ ka: 'upload', en: 'en1' });
});

it('never reports the English video as replaced when it was the default', () => {
  const next = withReplacedDefault(apply(empty, 'en', 'en1'), 'upload');
  expect(next.replaced).toEqual([]);
  expect(lessonVideoIds({ bunnyVideoId: 'upload', generatedContent: next.generatedContent })).toEqual({ ka: 'upload', en: 'en1' });
});

it('clearing the video removes every language', () => {
  const both = apply(apply(empty, 'ka', 'ka1'), 'en', 'en1');
  const next = withReplacedDefault(both, null);
  expect(next.replaced.sort()).toEqual(['en1', 'ka1']);
  expect(lessonVideoIds({ bunnyVideoId: null, generatedContent: next.generatedContent })).toEqual({});
  expect(allLessonVideoIds(both).sort()).toEqual(['en1', 'ka1']);
});
