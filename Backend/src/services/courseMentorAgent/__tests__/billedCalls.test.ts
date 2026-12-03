// The mentor token ledger books EVERY billed provider response of a model call - also the ones that were rejected and retried, and also when
// the call finally fails. Real database (mentor_ai_usage); the provider is faked at the Azure client / callTextModel boundary.
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { callTextModel } from '../../ai/aiAgentService';
import { callAzureChatCompletionFull } from '../../ai/azureChatCompletionService';
import { chatWithMain, jsonWithModel } from '../mentorModels';
import { z } from 'zod';

jest.mock('../../ai/aiAgentService', () => ({ ...jest.requireActual('../../ai/aiAgentService'), callTextModel: jest.fn() }));
jest.mock('../../ai/azureChatCompletionService', () => ({ ...jest.requireActual('../../ai/azureChatCompletionService'), callAzureChatCompletionFull: jest.fn() }));
const textModel = jest.mocked(callTextModel);
const azureFull = jest.mocked(callAzureChatCompletionFull);

type Usage = { promptTokens: number; completionTokens: number };
const users: string[] = [];
let userId = '';

beforeEach(async () => {
  textModel.mockReset();
  azureFull.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const u = await createUser({ role: 'Student' });
  users.push(u.id);
  userId = u.id;
});
afterAll(async () => {
  await prisma.mentorAiUsage.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

const booked = async () => {
  const rows = await prisma.mentorAiUsage.findMany({ where: { userId } });
  return { rows: rows.length, prompt: rows.reduce((n, r) => n + r.promptTokens, 0), completion: rows.reduce((n, r) => n + r.completionTokens, 0), kinds: rows.map((r) => r.kind) };
};

describe('jsonWithModel (main tier)', () => {
  const schema = z.object({ ok: z.boolean() });

  it('books the sum of all responses of a call that was retried inside and then succeeded (not only the last one)', async () => {
    textModel.mockImplementation((async (_p: string, _t?: number, _x?: unknown, o?: { onUsage?: (u: Usage) => void }) => {
      o?.onUsage?.({ promptTokens: 100, completionTokens: 10 }); // junk response, retried inside callTextModel
      o?.onUsage?.({ promptTokens: 100, completionTokens: 30 });
      return '{"ok":true}';
    }) as typeof callTextModel);
    await expect(jsonWithModel('main', 'p', schema, 500, { userId, kind: 'TASK' })).resolves.toEqual({ ok: true });
    expect(await booked()).toMatchObject({ rows: 1, prompt: 200, completion: 40, kinds: ['TASK_MAIN'] });
  });

  it('books the billed responses of a call that finally FAILS', async () => {
    textModel.mockImplementation((async (_p: string, _t?: number, _x?: unknown, o?: { onUsage?: (u: Usage) => void }) => {
      o?.onUsage?.({ promptTokens: 100, completionTokens: 50 });
      throw new Error('unusable');
    }) as typeof callTextModel);
    await expect(jsonWithModel('main', 'p', schema, 500, { userId, kind: 'TASK' })).rejects.toThrow('unusable');
    expect(await booked()).toMatchObject({ rows: 2, prompt: 200, completion: 100 }); // two attempts of jsonWithModel, each booked
  });

  it('a failure that bills nothing books nothing (and a call without a meter books nothing at all)', async () => {
    textModel.mockRejectedValue(new Error('down'));
    await expect(jsonWithModel('main', 'p', schema, 500, { userId, kind: 'TASK' })).rejects.toThrow('down');
    expect((await booked()).rows).toBe(0);
    textModel.mockImplementation((async (_p: string, _t?: number, _x?: unknown, o?: { onUsage?: (u: Usage) => void }) => {
      o?.onUsage?.({ promptTokens: 1, completionTokens: 1 });
      return '{"ok":true}';
    }) as typeof callTextModel);
    await jsonWithModel('main', 'p', schema, 500);
    expect((await booked()).rows).toBe(0);
  });
});

describe('chatWithMain', () => {
  it('books the billed EMPTY responses the Azure client rejected and retried, when the whole call then fails', async () => {
    azureFull.mockImplementation((async (o: { onUsage?: (u: Usage) => void }) => {
      o.onUsage?.({ promptTokens: 300, completionTokens: 0 });
      o.onUsage?.({ promptTokens: 300, completionTokens: 0 });
      throw new Error('AI provider returned an empty response.');
    }) as unknown as typeof callAzureChatCompletionFull);
    await expect(chatWithMain([{ role: 'user', content: 'hi' }], 100, { userId, kind: 'CHAT' })).rejects.toThrow(/empty response/);
    expect(await booked()).toMatchObject({ rows: 1, prompt: 600, completion: 0, kinds: ['CHAT_MAIN'] });
  });

  it('on success books ALL billed responses (the rejected one too), without counting the final one twice', async () => {
    azureFull.mockImplementation((async (o: { onUsage?: (u: Usage) => void }) => {
      o.onUsage?.({ promptTokens: 300, completionTokens: 0 }); // empty, rejected
      o.onUsage?.({ promptTokens: 300, completionTokens: 80 }); // the answer
      return { content: 'answer', usage: { promptTokens: 300, completionTokens: 80 } };
    }) as unknown as typeof callAzureChatCompletionFull);
    await expect(chatWithMain([{ role: 'user', content: 'hi' }], 100, { userId, kind: 'CHAT' })).resolves.toBe('answer');
    expect(await booked()).toMatchObject({ rows: 1, prompt: 600, completion: 80 });
  });

  it('a client that reports nothing falls back to the usage of its result', async () => {
    azureFull.mockResolvedValue({ content: 'answer', usage: { promptTokens: 50, completionTokens: 5 } });
    await chatWithMain([{ role: 'user', content: 'hi' }], 100, { userId, kind: 'CHAT' });
    expect(await booked()).toMatchObject({ rows: 1, prompt: 50, completion: 5 });
  });
});
