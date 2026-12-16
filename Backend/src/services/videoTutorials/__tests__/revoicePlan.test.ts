// Re-voicing old videos is limited by code: batch size, queue room, nothing generated twice, cheap jobs first.
import { REVOICE_MAX_PER_REQUEST, REVOICE_MAX_QUEUED, RevoiceCandidate, planRevoice } from '../revoicePlan';
import { lessonVideoStatus } from '../lessonInteractive';

jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../../integrations/imageStorage', () => ({ uploadImage: jest.fn() }));
jest.mock('../lessonDraft', () => ({ DEFAULT_PRACTICE_MINUTES: 12, draftFullLessonPlan: jest.fn() }));
jest.mock('../render', () => ({ MAX_LESSON_CAPTIONS: 320, renderTutorialVideo: jest.fn() }));

const cand = (id: string, video: Partial<RevoiceCandidate['video']> = {}, language: RevoiceCandidate['language'] = 'ka'): RevoiceCandidate =>
  ({ lessonId: id, title: id, language, video: { hasPlan: false, voices: [], ...video } });
const free = { activeJobs: 0, busy: () => false };

describe('planRevoice', () => {
  it('voices a stored plan again, and rebuilds an old video that has none', () => {
    const plan = planRevoice([cand('old'), cand('new', { hasPlan: true, voice: 'Kore' })], 'Aoede', free);
    expect(plan.actions.map((a) => [a.lessonId, a.kind])).toEqual([['new', 'addVoice'], ['old', 'rebuild']]);
  });
  it('never repeats a video that is already in that voice', () => {
    const plan = planRevoice([cand('a', { hasPlan: true, voice: 'Aoede' }), cand('b', { hasPlan: true, voices: ['Aoede'] })], 'Aoede', free);
    expect(plan.actions).toEqual([]);
    expect(plan.skipped.map((s) => s.reason)).toEqual(['already-in-voice', 'already-in-voice']);
  });
  it('starts at most one small batch and reports what is left', () => {
    const many = Array.from({ length: 12 }, (_, i) => cand(`l${i}`, { hasPlan: true }));
    const plan = planRevoice(many, 'Aoede', { ...free, limit: 99 });
    expect(plan.actions).toHaveLength(REVOICE_MAX_PER_REQUEST);
    expect(plan.remaining).toBe(12 - REVOICE_MAX_PER_REQUEST);
  });
  it('starts nothing when the server queue is full, and only fills the room that is left', () => {
    const many = Array.from({ length: 6 }, (_, i) => cand(`l${i}`, { hasPlan: true }));
    expect(planRevoice(many, 'Aoede', { ...free, activeJobs: REVOICE_MAX_QUEUED }).actions).toEqual([]);
    expect(planRevoice(many, 'Aoede', { ...free, activeJobs: REVOICE_MAX_QUEUED - 2 }).actions).toHaveLength(2);
  });
  it('skips a video whose job is already running', () => {
    const plan = planRevoice([cand('a', { hasPlan: true })], 'Aoede', { activeJobs: 0, busy: () => true });
    expect(plan.actions).toEqual([]);
    expect(plan.skipped[0].reason).toBe('busy');
  });
});

describe('lessonVideoStatus', () => {
  it('tells voice, stored plan and extra voices per language (old videos: no voice, no plan)', () => {
    const content = { interactive: { ka: { mp4Url: 'x', seconds: 1, checkpoints: [], renderedAt: 'n' }, en: { mp4Url: 'y', seconds: 1, checkpoints: [], renderedAt: 'n', voice: 'Aoede', plan: { slides: [], checkpoints: [] }, voices: { Kore: {} } } } };
    expect(lessonVideoStatus({ generatedContent: content })).toEqual({ ka: { voice: undefined, hasPlan: false, voices: [] }, en: { voice: 'Aoede', hasPlan: true, voices: ['Kore'] } });
  });
});
