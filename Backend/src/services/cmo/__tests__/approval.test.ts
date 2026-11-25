// "Approve whole campaign": approves only DRAFT posts with ready visuals,
// through the same onPostApproved hook as a single approval.
import { prisma } from '../../../lib/prisma';
import { approveCampaign } from '../approval';
import { onPostApproved } from '../../social/publisher';

jest.mock('../../../lib/prisma', () => ({ prisma: { cmoTask: { findMany: jest.fn() }, marketingPost: { updateMany: jest.fn() } } }));
jest.mock('../../social/publisher', () => ({ onPostApproved: jest.fn(async () => ({ scheduled: true, calendarWarning: null })) }));
const db = prisma as jest.Mocked<typeof prisma>;

it('approves every draft post of the campaign and releases each task', async () => {
  (db.cmoTask.findMany as jest.Mock).mockResolvedValue([
    { id: 't1', marketingPost: { id: 'p1', status: 'DRAFT', visualsStatus: 'READY' } },
    { id: 't2', marketingPost: { id: 'p2', status: 'DRAFT', visualsStatus: null } },
    { id: 't3', marketingPost: { id: 'p3', status: 'REJECTED', visualsStatus: 'READY' } },
    { id: 't4', marketingPost: { id: 'p4', status: 'DRAFT', visualsStatus: 'FAILED' } },
  ]);
  (db.marketingPost.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  expect(await approveCampaign('c1', 'admin1')).toEqual({ approved: 2, skipped: ['p4'] });
  expect((db.cmoTask.findMany as jest.Mock).mock.calls[0][0].where).toMatchObject({ campaignId: 'c1', status: 'PENDING_APPROVAL' });
  expect(db.marketingPost.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'p1', status: 'DRAFT' }, data: expect.objectContaining({ status: 'APPROVED', approvedById: 'admin1' }) }));
  expect((onPostApproved as jest.Mock).mock.calls.map((c) => c[0])).toEqual(['p1', 'p2']);
});

it('does not re-approve a post another admin moved meanwhile', async () => {
  (db.cmoTask.findMany as jest.Mock).mockResolvedValue([{ id: 't1', marketingPost: { id: 'p1', status: 'DRAFT', visualsStatus: 'READY' } }]);
  (db.marketingPost.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  (onPostApproved as jest.Mock).mockClear();
  expect(await approveCampaign('c1', 'admin1')).toEqual({ approved: 0, skipped: [] });
  expect(onPostApproved).not.toHaveBeenCalled();
});
