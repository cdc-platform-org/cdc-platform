// remainingToday(): how many mentor units a learner still has today (cap minus today's counter), the number behind the "N messages left today"
// hint next to the lesson mentor. Real database for the counters; the learning plan (trial or not) is mocked so the test controls the cap.
import { prisma } from '../../../lib/prisma';
import { createUser } from '../../../test/factories';
import { DAILY_LIMITS, consumeUsage, remainingToday } from '../usageLimits';
import { TRIAL_DAILY_MENTOR_LIMITS } from '../../learning/learningTrialService';
import { resolveLearningPlan } from '../../learning/learningAccessService';

jest.mock('../../learning/learningAccessService', () => ({ ...jest.requireActual('../../learning/learningAccessService'), resolveLearningPlan: jest.fn() }));
const plan = jest.mocked(resolveLearningPlan);

const created: string[] = [];
const person = async () => {
  const user = await createUser();
  created.push(user.id);
  return user;
};

afterAll(async () => {
  await prisma.mentorUsageDay.deleteMany({ where: { studentId: { in: created } } });
  await prisma.user.deleteMany({ where: { id: { in: created } } });
  await prisma.$disconnect();
});

describe('remainingToday', () => {
  it('starts at the normal daily cap and counts down with every message', async () => {
    plan.mockResolvedValue('NONE' as never);
    const me = await person();
    expect(await remainingToday(me.id, 'messages')).toBe(DAILY_LIMITS.messages);
    await consumeUsage(me.id, 'messages');
    await consumeUsage(me.id, 'messages');
    expect(await remainingToday(me.id, 'messages')).toBe(DAILY_LIMITS.messages - 2);
  });

  it('uses the small trial cap while only the free trial is active, and reaches 0 exactly at the limit', async () => {
    plan.mockResolvedValue('TRIAL' as never);
    const me = await person();
    expect(await remainingToday(me.id, 'messages')).toBe(TRIAL_DAILY_MENTOR_LIMITS.messages);
    for (let i = 0; i < TRIAL_DAILY_MENTOR_LIMITS.messages; i++) await consumeUsage(me.id, 'messages');
    expect(await remainingToday(me.id, 'messages')).toBe(0);
    await expect(consumeUsage(me.id, 'messages')).rejects.toMatchObject({ status: 429, code: 'DAILY_LIMIT' });
    expect(await remainingToday(me.id, 'messages')).toBe(0); // the refused attempt gave its unit back: never negative
  });

  it('is per kind: messages and escalations are counted separately', async () => {
    plan.mockResolvedValue('NONE' as never);
    const me = await person();
    await consumeUsage(me.id, 'messages');
    expect(await remainingToday(me.id, 'escalations')).toBe(DAILY_LIMITS.escalations);
  });
});
