// Slot rules of the marketing planner (slots.ts) and the FB+IG pair helper:
// the plan must reach the requested Facebook/Instagram numbers even when the
// model returns too few slots or two on one day; appends never reuse a taken day.
import { acceptSlots, fillMissingSlots, firstOpenDay, slotKey, SlotKey } from '../slots';
import type { PlannedSlot } from '../agent';

jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { matchPair, takenDays } = require('../index');

const WEEK = new Date('2026-11-22T20:00:00Z'); // Mon 23 Nov 00:00 Tbilisi
const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
const slot = (platform: 'FACEBOOK' | 'INSTAGRAM', dayIndex: number, productId = 'p1'): PlannedSlot => ({ productId, platform, dayIndex, hour: 19, angle: 'a' });
const rules = (want: { FACEBOOK: number; INSTAGRAM: number }, taken: SlotKey[] = [], minDay = 0) => ({
  want,
  taken: new Set<SlotKey>(taken),
  minDay,
  productIds: new Set(ids),
  rankedProductIds: ids,
  defaultHour: 19,
});
const angle = () => 'fallback';

describe('marketing planner slots', () => {
  it('firstOpenDay: future week from Monday, running week from tomorrow, past week none', () => {
    expect(firstOpenDay(WEEK, new Date('2026-11-20T10:00:00Z'))).toBe(0);
    expect(firstOpenDay(WEEK, new Date('2026-11-25T10:00:00Z'))).toBe(3); // Wednesday -> Thursday
    expect(firstOpenDay(WEEK, new Date('2026-11-29T10:00:00Z'))).toBe(7); // Sunday -> nothing left
    expect(firstOpenDay(WEEK, new Date('2026-12-05T10:00:00Z'))).toBe(7);
  });

  it('drops two Facebook posts on one day, unknown products and past days', () => {
    const out = acceptSlots(
      [slot('FACEBOOK', 1), slot('FACEBOOK', 1, 'p2'), slot('FACEBOOK', 2, 'nope'), slot('FACEBOOK', 0, 'p3'), slot('INSTAGRAM', 1)],
      rules({ FACEBOOK: 3, INSTAGRAM: 3 }, [], 1)
    );
    expect(out.map((s) => slotKey(s.platform, s.dayIndex))).toEqual(['FACEBOOK:1', 'INSTAGRAM:1']);
  });

  it('tops Facebook up to 3 when the model returned only one (the under-generation bug)', () => {
    const accepted = acceptSlots([slot('FACEBOOK', 1), slot('INSTAGRAM', 2, 'p2'), slot('INSTAGRAM', 4, 'p3'), slot('INSTAGRAM', 6, 'p4')], rules({ FACEBOOK: 3, INSTAGRAM: 3 }));
    const out = fillMissingSlots(accepted, rules({ FACEBOOK: 3, INSTAGRAM: 3 }), angle);
    const fb = out.filter((s) => s.platform === 'FACEBOOK');
    expect(fb).toHaveLength(3);
    expect(new Set(fb.map((s) => s.dayIndex)).size).toBe(3);
    expect(out.filter((s) => s.platform === 'INSTAGRAM')).toHaveLength(3);
    expect(fb.filter((s) => s.angle === 'fallback')).toHaveLength(2);
  });

  it('append: avoids taken days and past days; with every day taken it still adds one', () => {
    const out = fillMissingSlots([], rules({ FACEBOOK: 1, INSTAGRAM: 0 }, ['FACEBOOK:3', 'FACEBOOK:4'], 3), angle);
    expect(out).toHaveLength(1);
    expect([5, 6]).toContain(out[0].dayIndex);
    const full = (['FACEBOOK:4', 'FACEBOOK:5', 'FACEBOOK:6'] as SlotKey[]);
    const crowded = fillMissingSlots([], rules({ FACEBOOK: 1, INSTAGRAM: 0 }, full, 4), angle);
    expect(crowded).toHaveLength(1);
    expect(crowded[0].dayIndex).toBeGreaterThanOrEqual(4);
  });

  it('prefers products not used this week', () => {
    const out = fillMissingSlots([], { ...rules({ FACEBOOK: 1, INSTAGRAM: 0 }), usedProductIds: new Set(['p1', 'p2']) }, angle);
    expect(out[0].productId).toBe('p3');
  });

  it('a pair is one product, one angle, one day', () => {
    const out = matchPair([{ ...slot('FACEBOOK', 2, 'p1'), angle: 'fb angle' }, { ...slot('INSTAGRAM', 5, 'p2'), hour: 12 }]);
    const ig = out.find((s: PlannedSlot) => s.platform === 'INSTAGRAM');
    expect(ig).toMatchObject({ productId: 'p1', angle: 'fb angle', dayIndex: 2, hour: 12 });
  });

  it('takenDays ignores rejected posts and stories, keeps CMO/pipeline days', () => {
    const at = (day: number) => new Date(WEEK.getTime() + day * 86_400_000 + 19 * 3_600_000);
    const taken = takenDays(WEEK, [
      { status: 'DRAFT', platform: 'FACEBOOK', source: 'CMO', mediaType: 'IMAGE', scheduledAt: at(1), productId: 'x' },
      { status: 'REJECTED', platform: 'FACEBOOK', source: 'PLANNER', mediaType: 'IMAGE', scheduledAt: at(2), productId: 'x' },
      { status: 'APPROVED', platform: 'INSTAGRAM', source: 'PIPELINE', mediaType: 'STORY', scheduledAt: at(3), productId: 'x' },
    ]);
    expect([...taken]).toEqual(['FACEBOOK:1']);
  });
});
