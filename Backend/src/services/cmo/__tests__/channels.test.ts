import { pinterestBoard, publishContent, publishPin, PublishPayload } from '../channels';

const payload: PublishPayload = { title: 'CDC print', caption: 'Hook #CDCStudio https://etsy.com/listing/1', link: 'https://etsy.com/listing/1', images: ['https://cdn.test/1.jpg'], video: 'https://cdn.test/reel.mp4' };
const response = (data: unknown, status = 200) => ({ ok: status < 400, status, json: async () => data }) as Response;
beforeEach(() => {
  process.env.META_PAGE_ACCESS_TOKEN = 'test-secret';
  process.env.META_PAGE_ID = 'page1';
  process.env.INSTAGRAM_BUSINESS_ACCOUNT_ID = 'ig1';
  delete process.env.PINTEREST_ACCESS_TOKEN;
  delete process.env.CMO_PINTEREST_BOARDS;
  delete process.env.PINTEREST_BOARD_ID;
  delete process.env.PINTEREST_BOARD_ID_GE;
});
it('handles invalid optional board mappings without errors', () => {
  for (const value of ['null', '[]', 'bad json', '{"wall-art":123}']) {
    process.env.CMO_PINTEREST_BOARDS = value;
    expect(pinterestBoard('wall-art', 'GE')).toBeUndefined();
  }
  process.env.CMO_PINTEREST_BOARDS = '{"wall-art:GE":"123","wall-art":"456"}';
  expect(pinterestBoard('wall-art', 'GE')).toBe('123');
  expect(pinterestBoard('wall-art', 'US')).toBe('456');
});

it('skips Pinterest cleanly without a token or board and makes no request', async () => {
  const f = jest.fn();
  expect(await publishPin(payload, f)).toMatchObject({ status: 'SKIPPED' });
  process.env.PINTEREST_ACCESS_TOKEN = 'pin-token';
  expect(await publishPin(payload, f)).toMatchObject({ status: 'SKIPPED' });
  expect(f).not.toHaveBeenCalled();
});
it('publishes a Pin with its board, direct shop link and image source', async () => {
  process.env.PINTEREST_ACCESS_TOKEN = 'pin-token';
  const f = jest.fn(async (..._args: Parameters<typeof fetch>) => response({ id: 'pin1' }));
  expect(await publishPin({ ...payload, boardId: '123' }, f)).toEqual({ status: 'PUBLISHED', id: 'pin1' });
  expect(JSON.parse(String(f.mock.calls[0]?.[1]?.body))).toMatchObject({ board_id: '123', link: payload.link,
    media_source: { source_type: 'image_url', url: payload.images[0] } });
});
it('uses Instagram STORIES container, polls and publishes it', async () => {
  const f = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(response({ id: 'container1' }))
    .mockResolvedValueOnce(response({ status_code: 'FINISHED' }))
    .mockResolvedValueOnce(response({ id: 'story1' }));
  expect(await publishContent('INSTAGRAM', 'STORY', payload, { fetchImpl: f, sleep: async () => {} })).toEqual({ status: 'PUBLISHED', id: 'story1' });
  expect(JSON.parse(String(f.mock.calls[0][1]?.body))).toEqual({ media_type: 'STORIES', image_url: payload.images[0] });
  expect(String(f.mock.calls[2][0])).toContain('/ig1/media_publish');
});
it('builds five child containers before the Instagram carousel', async () => {
  let index = 0;
  const f = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(async (url, init) => {
    if (init?.method === 'GET') return response({ status_code: 'FINISHED' });
    if (String(url).endsWith('/media_publish')) return response({ id: 'post1' });
    return response({ id: `container${++index}` });
  });
  await publishContent('INSTAGRAM', 'CAROUSEL', { ...payload, images: Array.from({ length: 5 }, (_, i) => `https://cdn.test/${i}.jpg`) }, { fetchImpl: f });
  const bodies = f.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(String(init?.body)));
  expect(bodies.filter(b => b.is_carousel_item)).toHaveLength(5);
  expect(bodies.find(b => b.media_type === 'CAROUSEL').children).toBe('container1,container2,container3,container4,container5');
});
it('publishes Facebook Reels using start, CDN upload, processing and finish', async () => {
  const f = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(response({ video_id: 'video1', upload_url: 'https://rupload.facebook.com/video-upload/video1' }))
    .mockResolvedValueOnce(response({ success: true }))
    .mockResolvedValueOnce(response({ status: { video_status: 'ready' } }))
    .mockResolvedValueOnce(response({ success: true }));
  expect(await publishContent('FACEBOOK', 'REEL', payload, { fetchImpl: f })).toEqual({ status: 'PUBLISHED', id: 'video1' });
  expect(String(f.mock.calls[0][0])).toContain('/page1/video_reels');
  expect(f.mock.calls[1][1]?.headers).toMatchObject({ file_url: payload.video });
  expect(JSON.parse(String(f.mock.calls[3][1]?.body))).toMatchObject({ upload_phase: 'finish', video_id: 'video1', video_state: 'PUBLISHED' });
  expect(f.mock.calls.some(([url]) => String(url).includes('/videos'))).toBe(false);
});
it('refuses an untrusted upload host before exposing the Page token', async () => {
  const f = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValueOnce(response({ video_id: 'v1', upload_url: 'https://evil.test/upload' }));
  await expect(publishContent('FACEBOOK', 'REEL', payload, { fetchImpl: f })).rejects.toThrow('Unexpected Meta upload host');
  expect(f).toHaveBeenCalledTimes(1);
});
it('does not publish Instagram media when processing fails', async () => {
  const f = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>().mockResolvedValueOnce(response({ id: 'c1' })).mockResolvedValueOnce(response({ status_code: 'ERROR' }));
  await expect(publishContent('INSTAGRAM', 'REEL', payload, { fetchImpl: f })).rejects.toThrow('ERROR');
  expect(f).toHaveBeenCalledTimes(2);
});
