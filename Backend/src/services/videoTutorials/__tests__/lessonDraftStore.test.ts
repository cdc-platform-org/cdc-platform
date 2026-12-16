// A drafted plan is saved before the render: reused after a restart, never shown to learners, never reused when it no longer fits.
import { LESSON_RULES_VERSION } from '../../learning/lessonBlueprint';
import { draftSourceHash, reusableDraft, withDraft, withoutDraft } from '../lessonDraftStore';
import { lessonInteractiveVideos } from '../lessonInteractive';
import type { TutorialPlan } from '../plan';

jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../../integrations/imageStorage', () => ({ uploadImage: jest.fn() }));
jest.mock('../lessonDraft', () => ({ DEFAULT_PRACTICE_MINUTES: 12, draftFullLessonPlan: jest.fn() }));
jest.mock('../render', () => ({ MAX_LESSON_CAPTIONS: 320, renderTutorialVideo: jest.fn() }));

const slide = (role: 'explain' | 'example' | 'remember') => ({ kind: 'bullets' as const, role, title: 't', bullets: [], narration: 'ა'.repeat(900) });
const cp = (afterSlide: number) => ({ afterSlide, question: 'q', options: ['a', 'b', 'c'], correctIndex: 0, praiseText: 'p', explanationText: 'e' });
const plan: TutorialPlan = { slides: [0, 1, 2].flatMap(() => [slide('explain'), slide('example'), slide('example'), slide('remember')]), checkpoints: [cp(3), cp(7), cp(11)] };
const blocks = (n: number): TutorialPlan => ({
  slides: Array.from({ length: n }, () => [slide('explain'), slide('example'), slide('example'), slide('remember')]).flat(),
  checkpoints: Array.from({ length: n }, (_, i) => cp(i * 4 + 3)),
});
const facts = { course: 'c', section: 's', title: 'Variables', notes: 'n', assignment: 'a' };
const hash = draftSourceHash(facts, 'ka', 12);
const oldVideo = { mp4Url: 'https://x/old.mp4', seconds: 60, checkpoints: [], renderedAt: 'r', voice: undefined };
// What the database returns after a restart: the same JSON, parsed again.
const reloaded = (content: unknown) => JSON.parse(JSON.stringify(content));

describe('saved draft', () => {
  it('is found again after a restart, so the re-run pays the text model nothing', () => {
    const saved = reloaded(withDraft({ interactive: { ka: oldVideo } }, { plan, language: 'ka', sourceHash: hash }));
    expect(reusableDraft(saved, 'ka', hash, 12)).toEqual(plan);
  });

  it('is never part of what learners get, and never touches the finished video they watch', () => {
    const content = withDraft({ interactive: { ka: oldVideo } }, { plan, language: 'ka', sourceHash: hash });
    const shown = lessonInteractiveVideos({ generatedContent: content });
    expect(shown.ka?.mp4Url).toBe('https://x/old.mp4');
    expect(JSON.stringify(shown)).not.toContain('interactiveDrafts');
    expect(JSON.stringify(shown)).not.toContain('ა'.repeat(50));
    expect((content.interactive as { ka: unknown }).ka).toEqual(oldVideo);
  });

  it('is not reused for another language, other rules, other lesson text or another practice length', () => {
    const saved = reloaded(withDraft({}, { plan, language: 'ka', sourceHash: hash }));
    expect(reusableDraft(saved, 'en', draftSourceHash(facts, 'en', 12), 12)).toBeNull();
    expect(reusableDraft(saved, 'ka', draftSourceHash({ ...facts, notes: 'edited' }, 'ka', 12), 12)).toBeNull();
    expect(reusableDraft(saved, 'ka', draftSourceHash(facts, 'ka', 0), 0)).toBeNull();
    const oldRules = reloaded(saved);
    oldRules.interactiveDrafts.ka.rules = 'video0-35/lesson35/q6/ex3';
    expect(oldRules.interactiveDrafts.ka.rules).not.toBe(LESSON_RULES_VERSION);
    expect(reusableDraft(oldRules, 'ka', hash, 12)).toBeNull();
  });

  it('is not reused when it no longer meets the standard or is damaged', () => {
    const tooLong = blocks(6); // 24 slides of 900 characters: about 30 minutes of Georgian speech, over the 20-minute cap
    expect(reusableDraft(withDraft({}, { plan: tooLong, language: 'ka', sourceHash: hash }), 'ka', hash, 12)).toBeNull();
    expect(reusableDraft({ interactiveDrafts: { ka: { plan: { slides: 'x' }, language: 'ka', rules: LESSON_RULES_VERSION, sourceHash: hash } } }, 'ka', hash, 12)).toBeNull();
    expect(reusableDraft(null, 'ka', hash, 12)).toBeNull();
  });

  it('is removed once its video is finished, other languages keep theirs', () => {
    let content: Record<string, unknown> = withDraft({}, { plan, language: 'ka', sourceHash: hash });
    // English is spoken faster than Georgian, so the same video length needs more blocks.
    const enPlan = blocks(4);
    content = withDraft(content, { plan: enPlan, language: 'en', sourceHash: draftSourceHash(facts, 'en', 12) });
    const after = withoutDraft(content, 'ka');
    expect(reusableDraft(after, 'ka', hash, 12)).toBeNull();
    expect(reusableDraft(after, 'en', draftSourceHash(facts, 'en', 12), 12)).not.toBeNull();
    expect(withoutDraft(after, 'en')).toEqual({});
  });
});
