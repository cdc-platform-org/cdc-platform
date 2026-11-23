// Preview-video queue: renders both sizes, uploads them, keeps an admin's
// own demo video, reports progress, and never throws on failure.
import { prisma } from '../../../../lib/prisma';
import { uploadImage } from '../../../integrations/imageStorage';
import { renderPreviewVideo } from '../render';
import { enqueueProductVideo } from '../queue';

jest.mock('../../../../lib/prisma', () => ({ prisma: { digitalProduct: { update: jest.fn(), updateMany: jest.fn() } } }));
jest.mock('../../../integrations/imageStorage', () => ({ uploadImage: jest.fn() }));
jest.mock('../render', () => ({ renderPreviewVideo: jest.fn() }));

const render = jest.mocked(renderPreviewVideo);
const upload = jest.mocked(uploadImage);

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it('renders square + portrait, uploads both and stores the URLs', async () => {
  render.mockImplementation(async (_imgs, size) => ({ mp4: Buffer.from(size.id), plan: {} as never }));
  upload.mockImplementation(async (p) => `https://cdn.test/${p.filename}`);
  const updates: string[] = [];
  await enqueueProductVideo('p1', [Buffer.from('a'), Buffer.from('b')], (u) => {
    updates.push(u.status);
  });
  expect(render.mock.calls.map((c) => `${c[1].width}x${c[1].height}`)).toEqual(['1080x1080', '1080x1350']);
  expect(upload.mock.calls.every((c) => c[0].mimetype === 'video/mp4')).toBe(true);
  expect(jest.mocked(prisma.digitalProduct.update).mock.calls[0][0]).toMatchObject({ where: { id: 'p1' }, data: { previewVideoPortraitUrl: expect.stringContaining('portrait') } });
  // Only fills previewVideoUrl when the admin has not set one.
  expect(jest.mocked(prisma.digitalProduct.updateMany).mock.calls[0][0]).toMatchObject({ where: { id: 'p1', previewVideoUrl: null } });
  expect(updates).toEqual(['RUNNING', 'DONE']);
});

it('reports FAILED (and does not throw) when ffmpeg fails', async () => {
  render.mockRejectedValueOnce(new Error('ffmpeg timed out after 240 s'));
  const updates: Array<{ status: string; error?: string }> = [];
  await expect(enqueueProductVideo('p2', [Buffer.from('a')], (u) => {
    updates.push(u);
  })).resolves.toBeUndefined();
  expect(updates.at(-1)).toMatchObject({ status: 'FAILED', error: expect.stringContaining('timed out') });
  expect(prisma.digitalProduct.update).not.toHaveBeenCalled();
});
