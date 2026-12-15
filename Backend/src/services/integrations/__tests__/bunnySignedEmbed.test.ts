process.env.BUNNY_STREAM_LIBRARY_ID = '4242';
process.env.BUNNY_STREAM_TOKEN_KEY = 'test-token-key';

import { createHash } from 'crypto';
import { signEmbedUrl, signEmbedsDeep, parseLibraryEmbed } from '../bunnySignedEmbed';

const ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const NOW = Date.UTC(2026, 0, 1, 10, 0, 0);
const plain = `https://player.mediadelivery.net/embed/4242/${ID}`;

it('signs a library embed the way Bunny checks it: SHA256(key + video id + expiry)', () => {
  const url = new URL(signEmbedUrl(plain, NOW));
  const expires = url.searchParams.get('expires')!;
  expect(url.searchParams.get('token')).toBe(createHash('sha256').update(`test-token-key${ID}${expires}`).digest('hex'));
  const hours = (Number(expires) - NOW / 1000) / 3600;
  expect(hours).toBeGreaterThanOrEqual(3);
  expect(hours).toBeLessThanOrEqual(6);
});

it('keeps the same link for a while, so a refetch does not reload the player', () => {
  expect(signEmbedUrl(plain, NOW + 60_000)).toBe(signEmbedUrl(plain, NOW));
});

it('re-signs an old signature, turns /play into /embed and keeps other parameters', () => {
  const url = new URL(signEmbedUrl(`https://iframe.mediadelivery.net/play/4242/${ID}?autoplay=true&token=old&expires=1`, NOW));
  expect(url.pathname).toBe(`/embed/4242/${ID}`);
  expect(url.searchParams.get('autoplay')).toBe('true');
  expect(url.searchParams.get('token')).toHaveLength(64);
  expect(Number(url.searchParams.get('expires'))).toBeGreaterThan(NOW / 1000);
});

it.each([
  `https://player.mediadelivery.net/embed/999/${ID}`,
  `http://player.mediadelivery.net/embed/4242/${ID}`,
  `https://player.mediadelivery.net.evil.example/embed/4242/${ID}`,
  'https://www.youtube.com/watch?v=abcdefghijk',
  `see ${plain}`,
  '',
])('leaves %j as it is', (value) => {
  expect(signEmbedUrl(value, NOW)).toBe(value);
  expect(parseLibraryEmbed(value)).toBeNull();
});

it('signs the links inside admin-written page content', () => {
  const content = signEmbedsDeep({ tools: [{ slug: 'a', instructionVideoUrl: plain, order: 1, off: null }] });
  expect(content.tools[0]).toMatchObject({ slug: 'a', order: 1, off: null });
  expect(content.tools[0].instructionVideoUrl).toContain('token=');
});
