import { COUNTED_EVENT_TYPES, PAUSE_MINUTES, ScopeAggregates, stateFromAggregates } from '../state';

const NOW = new Date('2026-11-29T10:00:00Z');
const at = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);
const agg = (over: Partial<ScopeAggregates> = {}): ScopeAggregates => ({ rulesAccepted: false, lastLimitAt: null, flagged: 0, warningsSinceLimit: 0, ...over });
const lesson = (a: ScopeAggregates, nowSeconds = 0, extra: Partial<Parameters<typeof stateFromAggregates>[1]> = {}) =>
  stateFromAggregates(a, { maxWarnings: 3, now: at(nowSeconds), pausesLesson: true, ...extra });

describe('stateFromAggregates', () => {
  it('starts clean', () => {
    expect(lesson(agg())).toEqual({ warnings: 0, maxWarnings: 3, rulesAccepted: false, paused: false, pausedUntil: null, remainingMs: 0, flagged: 0 });
  });

  it('reports the warnings of the current cycle and the accepted rules', () => {
    const state = lesson(agg({ warningsSinceLimit: 2, rulesAccepted: true }));
    expect(state).toMatchObject({ warnings: 2, rulesAccepted: true, paused: false });
  });

  it('counts focus loss, screenshot keys and copy / paste / cut, but forgives a right click', () => {
    expect(COUNTED_EVENT_TYPES).toEqual(['TAB_HIDDEN', 'WINDOW_BLUR', 'SCREENSHOT_KEY', 'COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CUT_ATTEMPT']);
    expect(COUNTED_EVENT_TYPES).not.toContain('CONTEXT_MENU');
  });

  it('pauses a lesson for the pause window after the limit and tells the browser how long is left (server clock)', () => {
    const during = lesson(agg({ lastLimitAt: at(20), flagged: 1 }), 21);
    expect(during.paused).toBe(true);
    expect(during.pausedUntil?.getTime()).toBe(at(20 + PAUSE_MINUTES * 60).getTime());
    expect(during.remainingMs).toBe((PAUSE_MINUTES * 60 - 1) * 1000);
    expect(during.flagged).toBe(1);
  });

  it('resumes when the pause is over and keeps the flag on record', () => {
    const after = lesson(agg({ lastLimitAt: at(20), flagged: 1 }), 20 + PAUSE_MINUTES * 60);
    expect(after).toMatchObject({ paused: false, pausedUntil: null, remainingMs: 0, flagged: 1 });
  });

  it('flags the exam but never pauses it', () => {
    const state = stateFromAggregates(agg({ lastLimitAt: at(9), flagged: 1 }), { maxWarnings: 3, now: at(10), pausesLesson: false });
    expect(state).toMatchObject({ paused: false, remainingMs: 0, flagged: 1 });
  });
});
