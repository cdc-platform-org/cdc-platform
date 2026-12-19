// Tool tutorial drafts: an AI plan with too many bullets is fitted instead of being swapped for the template; a translation that
// changes the bullet count is still refused (its structure must match the base plan, so nothing is joined there).
import { callTextModel } from '../../ai/aiAgentService';
import { generatePlan, translatePlan } from '../draft';
import { MAX_BULLETS, TutorialPlan } from '../plan';

jest.mock('../../ai/aiAgentService', () => ({ callTextModel: jest.fn(), isAiAgentConfigured: () => true }));
const ask = callTextModel as jest.Mock;

const facts = { key: 'tool:x', kind: 'tool' as const, title: { ka: 'ხელსაწყო', en: 'Tool' }, description: { ka: 'აღწერა.', en: 'Does things.' }, features: { ka: [], en: ['Fast', 'Easy'] }, pricing: { ka: '', en: '10 ₾' } };
const six = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const answer = (bullets: string[]) =>
  JSON.stringify({ slides: [{ kind: 'title', title: 'Tool', bullets: [], narration: 'Hello.' }, { kind: 'bullets', title: 'Key takeaways', bullets, narration: 'It is fast.' }] });

beforeEach(() => ask.mockReset());
const silence = jest.spyOn(console, 'error').mockImplementation(() => undefined);
afterAll(() => silence.mockRestore());

describe('generatePlan', () => {
  it('fits a slide with 6 bullets and keeps the AI plan', async () => {
    ask.mockResolvedValueOnce(answer(six));
    const { plan, source } = await generatePlan(facts, 'en');
    expect(source).toBe('ai');
    expect(plan.slides[1].bullets).toHaveLength(MAX_BULLETS);
    expect(plan.slides[1].bullets.join('; ')).toBe(six.join('; '));
  });
});

describe('translatePlan', () => {
  it('does not join a translation down to the base bullet count: one with 6 bullets for 4 is refused', async () => {
    const base: TutorialPlan = { slides: JSON.parse(answer(['A', 'B', 'C', 'D'])).slides, checkpoints: [] };
    ask.mockResolvedValueOnce(answer(['ა', 'ბ', 'გ', 'დ', 'ე', 'ვ']));
    const { plan, source } = await translatePlan(base, 'ka');
    expect(source).toBe('template');
    expect(plan).toBe(base);
  });
});
