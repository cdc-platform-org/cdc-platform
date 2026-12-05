// Lesson player transition table.
import { reduce, type PlayerState } from '../src/engine/player';

const s = (index: number, status: PlayerState['status'] = 'resolving'): PlayerState => ({ index, total: 3, status });

describe('player reduce', () => {
  it('found / notFound only while resolving', () => {
    expect(reduce(s(0), 'found').status).toBe('showing');
    expect(reduce(s(0), 'notFound').status).toBe('notFound');
    expect(reduce(s(0, 'showing'), 'notFound').status).toBe('showing');
  });
  it('advance / skip / next move forward and finish at the end', () => {
    expect(reduce(s(0, 'showing'), 'advance')).toEqual(s(1));
    expect(reduce(s(1, 'notFound'), 'skip')).toEqual(s(2));
    expect(reduce(s(2, 'showing'), 'next').status).toBe('done');
  });
  it('back stops at the first step; close ends; done is final', () => {
    expect(reduce(s(0, 'showing'), 'back')).toEqual(s(0, 'showing'));
    expect(reduce(s(2, 'showing'), 'back')).toEqual(s(1));
    expect(reduce(s(1, 'showing'), 'close').status).toBe('closed');
    expect(reduce({ ...s(2), status: 'done' }, 'back').status).toBe('done');
  });
});
