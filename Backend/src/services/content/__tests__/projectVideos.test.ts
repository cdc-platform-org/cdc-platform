// Project videos: which links the editor may save (the same shapes the public player plays), and the defensive read.
import { BACKEND_URL } from '../../../utils/env';
import { PROJECT_MAX_VIDEOS, projectVideoKind, projectVideosSchema, readProjectVideos } from '../projectVideos';

const stored = `${BACKEND_URL}/uploads/admin-media/video-1734000000000-0b7f3c2e-1d2a-4c55-9a77-1f0e2d3c4b5a.mp4`;
const bunny = 'https://iframe.mediadelivery.net/embed/123456/0b7f3c2e-1d2a-4c55-9a77-1f0e2d3c4b5a';

describe('projectVideoKind', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://youtu.be/dQw4w9WgXcQ', 'youtube'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'youtube'],
    ['https://vimeo.com/76979871', 'vimeo'],
    ['https://player.vimeo.com/video/76979871', 'vimeo'],
    [bunny, 'bunny'],
    [stored, 'file'],
  ])('%s -> %s', (url, kind) => {
    expect(projectVideoKind(url)).toBe(kind);
  });

  it.each([
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ', // not https
    'https://www.youtube.com/watch?v=short', // no real id: the player would show nothing
    'https://www.youtube.com/@channel',
    'https://evil.example/clip.mp4', // a file on another host
    `${BACKEND_URL}/uploads/projects/video-1.mp4`, // our storage, but not the video upload folder
    `${BACKEND_URL}/uploads/admin-media/image-1.png`,
    `${BACKEND_URL}/uploads/admin-media/../secret/video-1.mp4`,
    'https://user:pw@vimeo.com/76979871',
    'javascript:alert(1)',
    `https://vimeo.com/${'1'.repeat(600)}`,
  ])('refuses %s', (url) => {
    expect(projectVideoKind(url)).toBeNull();
  });
});

describe('projectVideosSchema', () => {
  it('trims, drops an empty title and stores a Bunny link without its signature', () => {
    const parsed = projectVideosSchema.parse([
      { url: `  ${bunny}?token=${'a'.repeat(64)}&expires=1999999999  `, title: '  ' },
      { url: stored, title: ' Hackathon highlights ' },
    ]);
    expect(parsed).toEqual([{ url: bunny, title: undefined }, { url: stored, title: 'Hackathon highlights' }]);
  });

  it(`allows at most ${PROJECT_MAX_VIDEOS} videos`, () => {
    const many = Array.from({ length: PROJECT_MAX_VIDEOS + 1 }, () => ({ url: 'https://youtu.be/dQw4w9WgXcQ' }));
    expect(projectVideosSchema.safeParse(many).success).toBe(false);
  });
});

describe('readProjectVideos', () => {
  it('keeps only well-formed entries of a free-form JSON column', () => {
    expect(readProjectVideos(null)).toEqual([]);
    expect(readProjectVideos({ url: stored })).toEqual([]);
    expect(readProjectVideos([null, 'x', { url: 5 }, { url: 'https://evil.example/a.mp4' }, { url: stored, title: 7 }, { url: bunny, title: ' Intro ' }])).toEqual([
      { url: stored },
      { url: bunny, title: 'Intro' },
    ]);
  });
});
