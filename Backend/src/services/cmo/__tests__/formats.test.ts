import sharp from 'sharp';
import { brandSlide, proportionsSlide, xml } from '../media';
import { destination, dripCalendar, localSlot } from '../schedule';
import { outlinedText } from '../typography';

describe('marketing formats and calendar', () => {
  it('uses day 1, 2, 4, 7 at Georgian editorial hour', () => {
    const slots = dripCalendar('GE', new Date('2026-11-25T08:00:00Z'));
    expect(slots.map(s => s.scheduledAt.toISOString())).toEqual([
      '2026-11-25T16:00:00.000Z', '2026-11-26T16:00:00.000Z', '2026-11-28T16:00:00.000Z', '2026-12-01T16:00:00.000Z',
    ]);
  });
  it('keeps the whole calendar in order after the launch hour', () => {
    const slots = dripCalendar('GE', new Date('2026-11-25T16:01:00Z'));
    expect(slots[0].scheduledAt.toISOString()).toBe('2026-11-26T16:00:00.000Z');
    expect(slots[3].scheduledAt.getTime() - slots[0].scheduledAt.getTime()).toBe(6 * 86400000);
  });
  it('honours daylight saving in US and European markets', () => {
    expect(localSlot(new Date('2026-07-01Z'), 'America/New_York', 19).getUTCHours()).toBe(23);
    expect(localSlot(new Date('2026-12-01Z'), 'America/New_York', 19).toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(localSlot(new Date('2026-03-28Z'), 'Europe/Berlin', 19).getUTCHours()).toBe(18);
    expect(localSlot(new Date('2026-03-29Z'), 'Europe/Berlin', 19).getUTCHours()).toBe(17);
  });
  it('does not substitute a Georgian shop link when an Etsy listing is missing', () => {
    expect(destination('p1', null, 'US')).toBeNull();
    expect(destination('p1', '123', 'EU')).toContain('etsy.com/listing/123');
    expect(destination('p1', null, 'GE')).toContain('/store/p1');
  });
  it('renders JPEG assets at Meta and Pinterest sizes without changing input bytes', async () => {
    const image = await sharp({ create: { width: 600, height: 800, channels: 3, background: '#ded5c0' } }).png().toBuffer();
    const copy = Buffer.from(image);
    for (const [width, height] of [[1080, 1350], [1080, 1920], [1000, 1500]]) {
      const out = await brandSlide(image, 'CDC <test>', width, height);
      expect(await sharp(out).metadata()).toMatchObject({ width, height, format: 'jpeg' });
    }
    expect(await sharp(await proportionsSlide(image)).metadata()).toMatchObject({ width: 1080, height: 1350 });
    expect(image.equals(copy)).toBe(true);
    expect(xml('<a&"')).toBe('&lt;a&amp;&quot;');
  });
  it('outlines Georgian glyphs from bundled fonts without requiring system fonts', async () => {
    const paths = outlinedText('ქართული ტექსტი CDC Studio', 0, 50, 35, 600, '#17332F');
    expect(paths).toContain('<path');
    expect(paths).not.toContain('<text');
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="640" height="80">${paths}</svg>`);
    const stats = await sharp(svg).stats();
    expect(stats.channels[3].max).toBeGreaterThan(0);
  });
});
