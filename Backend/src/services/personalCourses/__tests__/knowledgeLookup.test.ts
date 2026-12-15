/**
 * "Lego Aia" personal courses - the knowledge adapter (knowledge.ts): searchPassagesForGoal says whether the LOOKUP ITSELF failed (the strict switch
 * AIA_REQUIRE_KNOWLEDGE must not read an outage of the knowledge search as "the base has nothing"), and recordGoalGap says whether the gap was really stored
 * (the refusal text claims the topic "was passed to the team"). The retrieval and the gap table are mocked; nothing here touches a database.
 */
import { recordGoalGap, searchPassagesForGoal } from '../knowledge';
import { recordKnowledgeGap, retrieveGrounding } from '../../aiaKnowledge';

jest.mock('../../aiaKnowledge', () => ({ retrieveGrounding: jest.fn(), recordKnowledgeGap: jest.fn() }));
const retrieve = jest.mocked(retrieveGrounding);
const record = jest.mocked(recordKnowledgeGap);

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('searchPassagesForGoal', () => {
  it('returns the passages of a covered goal, not failed', async () => {
    retrieve.mockResolvedValue({ mode: 'keyword', verifiedInstallTools: [], excerpts: [{ n: 1, title: 'Guide', type: 'MANUAL_UPLOAD', text: 'SUM adds cells.', toolKey: null }] });
    expect(await searchPassagesForGoal('learn Excel')).toEqual({ passages: [{ source: 'Guide', text: 'SUM adds cells.' }], failed: false });
  });

  it('a goal with no material is "nothing found", not a failure', async () => {
    retrieve.mockResolvedValue(null);
    expect(await searchPassagesForGoal('quantum gardening')).toEqual({ passages: [], failed: false });
  });

  it('a lookup that broke reports failed: true (the retrieval calls onFailure before it answers null)', async () => {
    retrieve.mockImplementation(async (_query, options) => {
      options?.onFailure?.(new Error('database down'));
      return null;
    });
    expect(await searchPassagesForGoal('learn Excel')).toEqual({ passages: [], failed: true });
  });
});

describe('recordGoalGap', () => {
  it('is true only when the gap row was really stored', async () => {
    record.mockResolvedValue(true);
    expect(await recordGoalGap('learn Excel', 'en', [], true)).toBe(true);
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ topic: 'learn Excel', language: 'en', blocked: true, countRequest: true }));
    record.mockResolvedValue(false); // the list of open topics is full
    expect(await recordGoalGap('learn Excel', 'en', [], true)).toBe(false);
  });

  it('is false, never an exception, when the write fails', async () => {
    record.mockRejectedValue(new Error('db down'));
    expect(await recordGoalGap('learn Excel', 'en', [])).toBe(false);
  });
});
