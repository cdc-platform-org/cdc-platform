/**
 * Teacher "open lessons N days early" setting (lessonAccess.setOpenAheadDays): ownership is checked first, only 0-7 whole days are
 * accepted, and the value is stored on the group's course row. Prisma and the ownership check are mocked.
 */
import { setOpenAheadDays } from '../lessonAccess';
import { prisma } from '../../../lib/prisma';
import { assertTeacherOwnsCourse } from '../courseService';
import { CourseMentorError } from '../types';

jest.mock('../../../lib/prisma', () => ({ prisma: { mentorCourse: { update: jest.fn() } } }));
jest.mock('../courseService', () => ({ assertTeacherOwnsCourse: jest.fn() }));

const update = prisma.mentorCourse.update as jest.Mock;
const owns = assertTeacherOwnsCourse as jest.Mock;

beforeEach(() => { update.mockReset(); owns.mockReset().mockResolvedValue({}); });

describe('setOpenAheadDays', () => {
  it('stores 0-7 days on the course', async () => {
    await expect(setOpenAheadDays('t1', 'c1', 1)).resolves.toEqual({ openAheadDays: 1 });
    expect(update).toHaveBeenCalledWith({ where: { id: 'c1' }, data: { openAheadDays: 1 } });
    await setOpenAheadDays('t1', 'c1', 0);
    await setOpenAheadDays('t1', 'c1', 7);
    expect(update).toHaveBeenCalledTimes(3);
  });

  it.each([-1, 8, 1.5, Number.NaN])('rejects %p', async (days) => {
    await expect(setOpenAheadDays('t1', 'c1', days)).rejects.toMatchObject({ status: 400 });
    expect(update).not.toHaveBeenCalled();
  });

  it("refuses another teacher's course without writing", async () => {
    owns.mockRejectedValue(new CourseMentorError(404, 'Course not found.', 'NOT_FOUND'));
    await expect(setOpenAheadDays('other', 'c1', 1)).rejects.toMatchObject({ status: 404 });
    expect(update).not.toHaveBeenCalled();
  });
});
