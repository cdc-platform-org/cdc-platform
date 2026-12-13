// The learner page reads AI video lessons from Lesson.generatedContent.interactive; other generation keeps its own keys intact.
import { lessonInteractiveVideos } from '../lessonInteractive';
import { withGeneratedVideo, withReplacedDefault } from '../../learning/lessonVideos';

const video = { mp4Url: 'https://x/y.mp4', seconds: 60, checkpoints: [], renderedAt: '2026-12-13T00:00:00Z' };

describe('lessonInteractiveVideos', () => {
  it('returns the per-language videos, and {} for missing or odd content', () => {
    expect(lessonInteractiveVideos({ generatedContent: { interactive: { de: video } } })).toEqual({ de: video });
    for (const bad of [null, undefined, [], 'x', {}, { interactive: 5 }]) expect(lessonInteractiveVideos({ generatedContent: bad })).toEqual({});
  });
  it('survives Bunny video generation and a manual video replacement', () => {
    const lesson = { bunnyVideoId: null, generatedContent: { interactive: { ka: video } } };
    expect(lessonInteractiveVideos(withGeneratedVideo(lesson, 'en', 'abc'))).toEqual({ ka: video });
    expect(lessonInteractiveVideos(withReplacedDefault({ ...lesson, bunnyVideoId: 'abc' }, null))).toEqual({ ka: video });
  });
});
